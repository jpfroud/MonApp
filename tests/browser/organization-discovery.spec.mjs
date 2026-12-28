import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { connectBoard } from '../product/support.mjs';
import { registerByApi, showBoardOptionsGroup } from './support.mjs';
import { chooseOrganization, expectNoAdministration, manageOrganization, openAdminSection } from './home-support.mjs';

const discoveryTitle = 'Détection des informations';
const boardDialogTitle = 'Classification du tableau';
const organizationName = 'Organisation de la veille';
const spaceName = 'Espace de la veille';
const ruleName = 'Signal interne de recette';
const phrase = 'Projet Équinoxe';
const excerpt = 'Projet ÉQUINOXE avec un extrait synthétique de recette';
const pin = user => ({ 'X-Canevif-Account': user.id });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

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

test('organization owners maintain private discovery rules and analyse contents with a board write scope', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const editorContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  let writer;
  try {
    const editorPage = await editorContext.newPage();
    await Promise.all([registerByApi(page, 'Nora Détection'), registerByApi(editorPage, 'Alix Edition')]);
    const { user: owner } = await json(await page.request.get('/api/auth/me'));
    const { user: editor } = await json(await editorPage.request.get('/api/auth/me'));
    const { organization } = await json(await page.request.post('/api/organizations', { data: { name: organizationName } }), 201);
    const organizationPath = `/api/organizations/${organization.id}`;
    const adminPath = `${organizationPath}/data-discovery`;
    const { space } = await json(await page.request.post(`${organizationPath}/spaces`, { data: { name: spaceName } }), 201);
    const { token } = await json(await page.request.post(`${organizationPath}/invites`), 201);
    await json(await editorPage.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put(`/api/spaces/${space.id}/members/${editor.id}`, { data: { role: 'editor' } }));
    const { board } = await json(await page.request.post('/api/boards', {
      data: { name: 'Tableau de la veille', spaceId: space.id },
    }), 201);
    const scanPath = `/api/boards/${board.id}/data-discovery`;

    await openOrganization(page, organization.id);
    const admin = page.getByRole('region', { name: discoveryTitle, exact: true });
    await expect(admin.getByText('Aucune règle définie.', { exact: true })).toBeVisible();
    await button(admin, 'Ajouter une règle').click();
    const name = admin.getByRole('textbox', { name: 'Nom de la règle', exact: true });
    const field = admin.getByRole('textbox', { name: 'Expression 1', exact: true });
    const notes = admin.getByRole('checkbox', { name: 'Post-it', exact: true });
    await expect(name).toBeFocused();
    await name.fill(ruleName);
    await field.fill(phrase);
    await notes.check();
    const [saved] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === adminPath && response.request().method() === 'PUT'),
      button(admin, 'Enregistrer les règles').click(),
    ]);
    expect(saved.status()).toBe(200);
    await expect(admin.getByText('Règles enregistrées.', { exact: true })).toBeVisible();
    const { discovery } = await json(await page.request.get(adminPath, { headers: pin(owner) }));
    expect(discovery).toEqual({ version: 1, rules: [{ id: expect.any(String), name: ruleName, phrases: [phrase], objectTypes: ['sticky'] }] });
    await openAdminSection(page, 'Membres');
    await expect(name).toBeHidden();
    await openAdminSection(page, 'Données et classification');
    await expect(name).toHaveValue(ruleName);
    await expect(field).toHaveValue(phrase);
    await expect(notes).toBeChecked();
    await expect(admin.getByRole('checkbox', { name: 'Documents', exact: true })).not.toBeChecked();

    // Un membre choisit l’organisation, sans page d’administration.
    await editorPage.goto('/');
    await chooseOrganization(editorPage, organization.id);
    await expect(button(editorPage.getByRole('list', { name: 'Accès rapide aux salons', exact: true }), spaceName)).toBeVisible();
    await expectNoAdministration(editorPage);
    await expect(editorPage.getByText(discoveryTitle, { exact: true })).toHaveCount(0);
    const forbidden = await editorPage.request.get(adminPath, { headers: pin(editor) });
    expect(forbidden.status()).toBe(403);
    const forbiddenBody = await forbidden.text();
    expect(forbiddenBody).not.toContain(ruleName);
    expect(forbiddenBody).not.toContain(phrase);

    const session = (await editorContext.cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    expect(Boolean(session)).toBe(true);
    writer = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    expect(draftScope).toBeTruthy();
    async function createObject(type, text, x) {
      const object = { id: randomUUID(), type, text, x, y: 50, w: 260, h: 140 };
      const opId = randomUUID();
      writer.send({ type: 'op', draftScope, op: { id: opId, kind: 'create', object } });
      const committed = await writer.next(message => message.op?.id === opId || message.opId === opId);
      expect(committed.type).toBe('op');
    }
    await createObject('sticky', excerpt, 0);
    await createObject('sticky', 'Projet Équinoxes est un terme plus long', 280);
    await createObject('sticky', 'Projet de reprise puis Équinoxe', 560);

    await editorPage.goto(`/?board=${board.id}`);
    await expect(editorPage.locator('#connection-status')).toContainText('En direct');
    async function openClassification(target) {
      await button(target, 'Options du tableau').click();
      await showBoardOptionsGroup(target, 'Accès et collaboration');
      await button(target, boardDialogTitle).click();
      const dialog = target.getByRole('dialog', { name: boardDialogTitle, exact: true });
      await expect(dialog.getByText('Le catalogue de l’organisation apparaîtra ici après sa publication.', { exact: true })).toBeVisible();
      return dialog;
    }
    const editorDialog = await openClassification(editorPage);
    await expect(button(editorDialog, 'Analyser le tableau')).toHaveCount(0);
    const deniedScan = await editorPage.request.post(scanPath, { data: { draftScope }, headers: pin(editor) });
    expect(await json(deniedScan, 403)).toMatchObject({ code: 'forbidden' });

    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const dialog = await openClassification(page);
    const analyse = button(dialog, 'Analyser le tableau');
    async function runAnalysis() {
      const [response] = await Promise.all([
        page.waitForResponse(value => new URL(value.url()).pathname === scanPath && value.request().method() === 'POST'),
        analyse.click(),
      ]);
      expect(response.status()).toBe(200);
      expect(response.headers()['cache-control']).toBe('no-store');
      expect(await response.json()).toEqual({ result: { version: discovery.version, matchedRules: 1, matchedObjects: 1 } });
      await expect(dialog.getByText('1 règle correspondante · 1 objet concerné', { exact: true })).toBeVisible();
      await expect(dialog).not.toContainText(ruleName);
      await expect(dialog).not.toContainText(phrase);
      await expect(dialog).not.toContainText(excerpt);
    }
    await runAnalysis();
    const document = encodeBoardDocument({ title: phrase, blocks: [{ id: 'note', kind: 'paragraph', text: 'Extrait hors du type Notes' }] });
    await createObject('document', document, 840);
    await runAnalysis();
  } finally {
    await Promise.all([writer?.close(), editorContext.close()]);
  }
});
