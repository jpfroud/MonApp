import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { registerByApi, showBoardOptionsGroup } from './support.mjs';

const boardName = 'Synthèses de recette';
const spaceName = 'Espace des synthèses';
const levels = [
  { id: 'internal', name: 'Usage interne', color: 'blue', description: '', guidelineUrl: null },
  { id: 'limited', name: 'Diffusion limitée', color: 'amber', description: '', guidelineUrl: null },
  { id: 'restricted', name: 'Accès restreint', color: 'red', description: '', guidelineUrl: null },
];
const [internal, limited, restricted] = levels;
const highestRule = { name: 'Règle haute de recette', phrase: 'Dossier Orchidée', level: restricted };
const lowerRule = { name: 'Règle basse de recette', phrase: 'Accord Quartz', level: limited };
const expectedOrder = [highestRule, lowerRule];
const suggestionTitle = 'Niveau minimal conseillé';
const inadequateLevel = 'Lors de l’analyse, le niveau du tableau était inférieur à ce minimum.';
const classificationTitle = 'Classification du tableau';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const pin = user => ({ 'X-MonApp-Account': user.id });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function openOrganization(page, organizationId) {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Organisation', exact: true }).selectOption(organizationId);
  await expect(button(page.getByRole('list', { name: 'Espaces privés de l’organisation', exact: true }), spaceName)).toBeVisible();
}

test('discovery advises the highest matching published level and keeps referenced levels in the catalog', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const editorContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  let writer;
  try {
    const editorPage = await editorContext.newPage();
    await Promise.all([registerByApi(page, 'Nora Classification'), registerByApi(editorPage, 'Alix Édition')]);
    const { user: owner } = await json(await page.request.get('/api/auth/me'));
    const { user: editor } = await json(await editorPage.request.get('/api/auth/me'));
    const headers = pin(owner);
    const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Organisation des synthèses' } }), 201);
    const orgPath = `/api/organizations/${organization.id}`;
    const discoveryPath = `${orgPath}/data-discovery`;
    const catalogPath = `${orgPath}/classification`;
    const { space } = await json(await page.request.post(`${orgPath}/spaces`, { data: { name: spaceName } }), 201);
    const { token } = await json(await page.request.post(`${orgPath}/invites`), 201);
    await json(await editorPage.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put(`/api/spaces/${space.id}/members/${editor.id}`, { data: { role: 'editor' } }));
    const saveCatalog = async (expectedVersion, labels) => (await json(await page.request.put(catalogPath, {
      headers, data: { expectedVersion, catalog: { labels, defaultId: internal.id } },
    }))).state;
    const firstDraft = await saveCatalog(0, levels);
    const { state: published } = await json(await page.request.post(`${catalogPath}/publish`, {
      headers, data: { expectedVersion: firstDraft.version },
    }));
    const { board } = await json(await page.request.post('/api/boards', { data: { name: boardName, spaceId: space.id } }), 201);
    const boardPath = `/api/boards/${board.id}`;
    const scanPath = `${boardPath}/data-discovery`;
    const readBoard = async () => json(await page.request.get(boardPath));
    const readClassification = async () => (await json(await page.request.get(`${boardPath}/classification`, { headers }))).classification;
    const originalClassification = await readClassification();
    expect(originalClassification.labelId).toBe(internal.id);

    await openOrganization(page, organization.id);
    const discoveryPanel = page.locator('details.organization-discovery');
    await discoveryPanel.getByText('Détection des informations', { exact: true }).click();
    await expect(discoveryPanel.getByText('Aucune règle définie.', { exact: true })).toBeVisible();
    const mapping = discoveryPanel.getByRole('combobox', { name: suggestionTitle, exact: true });
    for (const rule of expectedOrder) {
      await button(discoveryPanel, 'Ajouter une règle').click();
      await discoveryPanel.getByRole('textbox', { name: 'Nom de la règle', exact: true }).fill(rule.name);
      await discoveryPanel.getByRole('textbox', { name: 'Expression 1', exact: true }).fill(rule.phrase);
      await discoveryPanel.getByRole('checkbox', { name: 'Notes', exact: true }).check();
      await expect(mapping).toHaveValue('');
      await mapping.selectOption(rule.level.id);
    }
    const [saved] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === discoveryPath && response.request().method() === 'PUT'),
      button(discoveryPanel, 'Enregistrer les règles').click(),
    ]);
    expect(saved.status()).toBe(200);
    expect(saved.request().postDataJSON()).toMatchObject({ expectedVersion: 0, catalogVersion: published.publishedVersion });
    await expect(discoveryPanel.getByText('Règles enregistrées.', { exact: true })).toBeVisible();
    const { discovery, classification } = await json(await page.request.get(discoveryPath, { headers }));
    expect(classification).toMatchObject({ version: published.publishedVersion,
      labels: levels.map(({ id, name, color }) => ({ id, name, color })) });
    expect(discovery).toEqual({ version: 1, rules: expectedOrder.map(rule => ({
      id: expect.any(String), name: rule.name, phrases: [rule.phrase], objectTypes: ['sticky'], minimumLabelId: rule.level.id,
    })) });

    const session = (await editorContext.cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
    expect(Boolean(session)).toBe(true);
    writer = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    expect(draftScope).toBeTruthy();
    async function createObject(type, text, x) {
      const object = { id: randomUUID(), type, text, x, y: 30, w: 240, h: 120 };
      const id = randomUUID();
      writer.send({ type: 'op', draftScope, op: { id, kind: 'create', object } });
      const committed = await writer.next(message => message.op?.id === id || message.opId === id);
      expect(committed.type).toBe('op');
      return committed.revision;
    }

    await createObject('text', 'Dossier ORCHIDEE hors du type Notes', 0);
    await createObject('sticky', 'Dossier Orchidées avec un préfixe seulement', 280);
    const denied = await json(await editorPage.request.post(scanPath, { headers: pin(editor), data: { draftScope } }), 403);
    expect(denied.code).toBe('forbidden');

    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Gérer le tableau');
    await button(page, classificationTitle).click();
    const dialog = page.getByRole('dialog', { name: classificationTitle, exact: true });
    const currentLevel = dialog.getByRole('combobox', { name: 'Niveau', exact: true });
    const analyse = button(dialog, 'Analyser le tableau');
    const outcome = dialog.getByRole('status').filter({ hasText: 'Dernière analyse' });
    const suggestion = outcome.getByText(suggestionTitle, { exact: true });
    const levelText = name => outcome.getByText(name, { exact: true });
    async function runAnalysis(matched, level, rank, boardRevision) {
      const [response] = await Promise.all([
        page.waitForResponse(value => new URL(value.url()).pathname === scanPath && value.request().method() === 'POST').then(async response => {
          expect(response.status()).toBe(200);
          expect(response.headers()['cache-control']).toBe('no-store');
          return response.json();
        }),
        analyse.click(),
      ]);
      expect(response).toEqual({ result: { version: discovery.version, matchedRules: matched, matchedObjects: matched,
        ...(level && { suggestion: { id: level.id, name: level.name, color: level.color, rank, currentRank: 1,
          catalogVersion: published.publishedVersion, boardRevision } }),
      } });
      const counts = matched === 1 ? '1 règle correspondante · 1 objet concerné'
        : `${matched} règles correspondantes · ${matched} objets concernés`;
      await expect(outcome).toContainText(counts);
      if (level) {
        await expect(suggestion).toBeVisible();
        await expect(levelText(level.name)).toBeVisible();
        await expect(dialog.getByText(inadequateLevel, { exact: true })).toBeVisible();
      } else await expect(suggestion).toHaveCount(0);
      await expect(currentLevel).toHaveValue(internal.id);
      for (const rule of expectedOrder) {
        await expect(dialog).not.toContainText(rule.name);
        await expect(dialog).not.toContainText(rule.phrase);
      }
    }

    await runAnalysis(0);
    const lowerRevision = await createObject('sticky', 'ACCÔRD QUARTZ sans extrait de recette', 560);
    await runAnalysis(1, limited, 2, lowerRevision);
    const higherRevision = await createObject('sticky', 'Dossier ORCHIDEE avec le texte de recette', 840);
    const beforeScan = await readBoard();
    expect(beforeScan.revision).toBe(higherRevision);
    await runAnalysis(2, restricted, 3, higherRevision);
    await expect(levelText(limited.name)).toHaveCount(0);
    await expect(dialog).not.toContainText('avec le texte de recette');
    expect(await readClassification()).toEqual(originalClassification);
    const afterScan = await readBoard();
    expect(afterScan).toMatchObject({ revision: beforeScan.revision, objects: beforeScan.objects,
      board: { classification: { id: internal.id } } });

    const removal = await saveCatalog(published.version, [internal, limited]);
    const { impact } = await json(await page.request.get(`${catalogPath}/impact?version=${removal.version}`, { headers }));
    expect(impact.blocked).toBe(true);
    expect(impact.rows.find(row => row.id === restricted.id)).toMatchObject({
      changes: ['removed'], counts: { active: 0, recoverable: 0, spaces: 0, rules: 1 }, blocked: true,
    });
    await openOrganization(page, organization.id);
    await page.getByText('Classification des tableaux', { exact: true }).click();
    const administration = page.locator('details.organization-classification');
    await button(administration, 'Publier le catalogue').click();
    const confirmationTitle = 'Confirmer la publication';
    const review = administration.getByRole('group', { name: confirmationTitle, exact: true });
    const table = review.getByRole('table', { name: 'Impact par niveau', exact: true });
    await expect(table.getByRole('columnheader', { name: 'Règles de détection', exact: true })).toBeVisible();
    const row = table.getByRole('row').filter({ hasText: restricted.name });
    await expect(row.getByText('Retrait', { exact: true })).toBeVisible();
    await expect(row.getByRole('cell')).toHaveText(['0', '0', '0', '1']);
    await expect(row.getByText('Niveau encore utilisé', { exact: true })).toBeVisible();
    await expect(button(review, confirmationTitle)).toBeDisabled();
    await expect(table).not.toContainText(highestRule.name);
    await expect(table).not.toContainText(boardName);
    const blocked = await json(await page.request.post(`${catalogPath}/publish`, {
      headers, data: { expectedVersion: removal.version },
    }), 409);
    expect(blocked.code).toBe('classification_label_in_use');
    expect((await json(await page.request.get(catalogPath, { headers }))).state).toEqual(removal);
  } finally {
    await Promise.all([writer?.close(), editorContext.close()]);
  }
});
