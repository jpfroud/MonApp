import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';
import { chooseOrganization, expectNoAdministration, manageOrganization } from './home-support.mjs';

const spaceName = 'Espace de classement';
const policyTitle = 'Classification automatique';
const reviewTitle = 'Impact de la classification automatique';
const classificationTitle = 'Classification du tableau';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const pin = user => ({ 'X-Canevif-Account': user.id });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function openOrganization(page, organizationId) {
  await page.goto('/');
  await chooseOrganization(page, organizationId);
  await expect(button(page.getByRole('list', { name: 'Accès rapide aux salons', exact: true }), spaceName)).toBeVisible();
  await manageOrganization(page, undefined, 'Données et classification');
}

test('a reviewed automation policy promotes the live board without removing the editor’s replication restriction', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const editorContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  let writer;
  try {
    const editorPage = await editorContext.newPage();
    await Promise.all([registerByApi(page, 'Nora Classement'), registerByApi(editorPage, 'Alix Édition')]);
    const { user: owner } = await json(await page.request.get('/api/auth/me'));
    const { user: editor } = await json(await editorPage.request.get('/api/auth/me'));
    const headers = pin(owner);
    const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Organisation du classement' } }), 201);
    const orgPath = `/api/organizations/${organization.id}`;
    const catalogPath = `${orgPath}/classification`;
    const policyPath = `${catalogPath}/automation`;
    const rulesPath = `${orgPath}/data-discovery`;
    const { space } = await json(await page.request.post(`${orgPath}/spaces`, { data: { name: spaceName } }), 201);
    const { token } = await json(await page.request.post(`${orgPath}/invites`), 201);
    await json(await editorPage.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put(`/api/spaces/${space.id}/members/${editor.id}`, { data: { role: 'editor' } }));

    const base = { id: 'interne', name: 'Interne', color: 'blue', description: '', guidelineUrl: null, restrictReplication: true };
    const high = { id: 'reserve', name: 'Réservé', color: 'red', description: '', guidelineUrl: null };
    const { state: draft } = await json(await page.request.put(catalogPath, { headers, data: {
      expectedVersion: 0, catalog: { defaultId: base.id, labels: [base, high] },
    } }));
    const { state: published } = await json(await page.request.post(`${catalogPath}/publish`, { headers, data: { expectedVersion: draft.version } }));
    const rule = { id: 'signal-prive', name: 'Signal privé du classement', phrases: ['Accord Quartz'],
      objectTypes: ['sticky'], minimumLabelId: high.id };
    await json(await page.request.put(rulesPath, { headers, data: {
      expectedVersion: 0, catalogVersion: published.publishedVersion, rules: [rule],
    } }));
    const { board } = await json(await page.request.post('/api/boards', {
      data: { name: 'Tableau de classement', spaceId: space.id },
    }), 201);
    const boardPath = `/api/boards/${board.id}`;
    const { draftScope: ownerScope } = await json(await page.request.get(boardPath));
    const readBoard = async () => json(await editorPage.request.get(boardPath));

    const cookie = (await editorContext.cookies(baseURL)).find(candidate => candidate.name === 'canevif_session');
    expect(Boolean(cookie)).toBe(true);
    writer = connectBoard(baseURL, board.id, `${cookie.name}=${cookie.value}`);
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    expect(draftScope).toBeTruthy();
    const note = { id: randomUUID(), type: 'sticky', x: 40, y: 50, w: 180, h: 90, text: 'ACCORD QUARTZ, détail synthétique' };
    const op = { id: randomUUID(), kind: 'create', object: note };
    writer.send({ type: 'op', draftScope, op });
    const committed = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
    expect(committed.type).toBe('op');

    await json(await page.request.put(`${rulesPath}/schedule`, { headers, data: { expectedVersion: 0, enabled: true } }));
    const reportHeaders = { ...headers, 'X-Canevif-Draft-Scope': ownerScope };
    await expect.poll(async () => (await json(await page.request.get(`${boardPath}/data-discovery`, { headers: reportHeaders }))).scheduled,
      { timeout: 15_000 }).toMatchObject({ current: true, boardRevision: committed.revision, result: { suggestion: { id: high.id } } });

    // Un membre choisit l’organisation, sans page d’administration.
    await editorPage.goto('/');
    await chooseOrganization(editorPage, organization.id);
    await expect(button(editorPage.getByRole('list', { name: 'Accès rapide aux salons', exact: true }), spaceName)).toBeVisible();
    await expectNoAdministration(editorPage);
    await expect(editorPage.getByText(policyTitle, { exact: true })).toHaveCount(0);
    await editorPage.goto(`/?board=${board.id}#object=${note.id}`);
    await expect(editorPage.locator('#connection-status')).toContainText('En direct');
    const badge = editorPage.getByRole('banner').locator('.board-classification');
    await expect(badge).toHaveText(base.name);
    const options = button(editorPage, 'Options du tableau');

    await openOrganization(page, organization.id);
    const panel = page.getByRole('region', { name: policyTitle, exact: true });
    await expect(panel.getByText('Politique publiée désactivée.', { exact: true })).toBeVisible();
    const choice = panel.getByRole('combobox', { name: 'Politique à préparer', exact: true });
    const examine = button(panel, 'Examiner l’impact de la publication');
    const review = panel.getByRole('group', { name: reviewTitle, exact: true });
    const publishedNotice = panel.getByText('Politique publiée.', { exact: true });
    const publish = button(review, 'Confirmer la publication');
    let publications = 0;
    page.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === policyPath) publications++;
    });
    async function stage(value, status) {
      await choice.selectOption(value);
      await button(panel, 'Enregistrer le brouillon').click();
      await expect(panel.getByText(status, { exact: true })).toBeVisible();
    }

    await stage('enabled', 'Brouillon d’activation enregistré.');
    const denied = await json(await editorPage.request.get(policyPath, { headers: pin(editor) }), 403);
    expect(denied).not.toHaveProperty('automation');
    async function reviewPromotion() {
      await examine.click();
      const table = review.getByRole('table', { name: 'Tableaux concernés', exact: true });
      const count = name => table.getByRole('row').filter({ hasText: name }).getByRole('cell');
      await expect(count('Tableaux actifs')).toHaveText('1');
      await expect(count('Résultats à jour')).toHaveText('1');
      await expect(count('Niveau à relever')).toHaveText('1');
      await expect(count('À analyser ou à actualiser')).toHaveText('0');
      await expect(review).not.toContainText(rule.name);
      await expect(review).not.toContainText(rule.phrases[0]);
      await expect(review).not.toContainText(note.text);
    }
    await reviewPromotion();
    await button(review, 'Annuler').click();
    await expect(review).toHaveCount(0);
    await expect(panel.getByText('Politique publiée désactivée.', { exact: true })).toBeVisible();
    await expect(panel.getByText('Brouillon d’activation enregistré.', { exact: true })).toBeVisible();
    await expect(badge).toHaveText(base.name);
    expect(publications).toBe(0);

    await reviewPromotion();
    await publish.click();
    await expect(publishedNotice).toBeVisible();
    await expect(panel.getByText('Politique publiée activée.', { exact: true })).toBeVisible();
    expect(publications).toBe(1);
    await expect(badge).toHaveText(high.name);
    await options.click();
    await showBoardOptionsGroup(editorPage, 'Exporter');
    await expect(editorPage.getByText('Exports réservés au propriétaire du tableau.', { exact: true })).toBeVisible();
    await expect(button(editorPage, 'Exporter en SVG')).toHaveCount(0);
    // Le titre du groupe s’appelle « Exporter » ; aucune commande d’export ne le suit.
    await expect(editorPage.getByRole('button', { name: /^Exporter\s/u })).toHaveCount(0);
    await showBoardOptionsGroup(editorPage, 'Accès et collaboration');
    await button(editorPage, classificationTitle).click();
    const dialog = editorPage.getByRole('dialog', { name: classificationTitle, exact: true });
    await expect(dialog.getByText(/^Niveau appliqué automatiquement\./u)).toContainText(base.name);
    await expect(dialog.getByRole('combobox', { name: 'Niveau', exact: true })).toHaveValue(high.id);
    await button(dialog.locator('.dialog-heading'), 'Fermer').click();
    await expect(dialog).toHaveCount(0);
    const properties = await showObjectProperties(editorPage, 'Disposition et position');
    const horizontal = properties.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
    await expect(horizontal).toHaveValue('40');
    await horizontal.fill('156');
    await horizontal.press('Tab');
    await expect.poll(readBoard).toMatchObject({ revision: committed.revision + 1, objects: [{ id: note.id, x: 156 }],
      board: { role: 'editor', classification: { id: high.id, restrictReplication: true } } });

    await stage('disabled', 'Brouillon de désactivation enregistré.');
    await examine.click();
    await expect(review).toContainText('Après désactivation, les tableaux conserveront leur dernier niveau attribué.');
    await publish.click();
    await expect(panel.getByText('Politique publiée désactivée.', { exact: true })).toBeVisible();
    await expect(badge).toHaveText(high.name);
    expect((await readBoard()).board.classification).toMatchObject({ id: high.id, restrictReplication: true });
  } finally {
    await Promise.all([writer?.close(), editorContext.close()]);
  }
});
