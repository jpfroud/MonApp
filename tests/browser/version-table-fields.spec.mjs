import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, openBoardHistory, registerByApi, selectFromSearch, showObjectProperties } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true });
const boardPath = boardId => '/api/boards/' + boardId;
const table = panel => panel.getByRole('table', { name: 'Cellules du tableau', exact: true });
const cell = (panel, address) => table(panel).getByRole('textbox', { name: 'Cellule ' + address, exact: true });
const liveStatus = page => page.locator('#connection-status');

async function getJson(page, path) {
  const response = await page.request.get(path);
  expect(response.status()).toBe(200);
  return response.json();
}

async function openGrid(page, boardId, objectId) {
  await page.goto('/?board=' + boardId + '#object=' + objectId);
  await expect(liveStatus(page)).toContainText('En direct');
  // Un lien vers un objet le sélectionne sans ouvrir ses propriétés.
  await showObjectProperties(page);
  const panel = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(table(panel)).toBeVisible();
  return panel;
}

async function submit(page, dialog, label, path) {
  const [response] = await Promise.all([
    page.waitForResponse(item => new URL(item.url()).pathname === path && item.request().method() === 'POST'),
    button(dialog, label).click(),
  ]);
  expect(response.status()).toBe(201);
  return response.json();
}

test('a named version shows its saved column types and restores the old cells to a private board', async ({ page, browser, baseURL }) => {
  test.setTimeout(110_000);
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Noa Grilles historiques'), registerByApi(reader, 'Lou Lecture')]);
    const { user } = await getJson(page, '/api/auth/me');
    const savedRows = [['Projet', 'Budget initial', 'Date prévue'], ['Préparer l’atelier', '-1,25', '2028-02-29']];
    const currentRows = [['Projet', 'Budget commenté', 'Date prévue'], ['Préparer l’atelier', 'À confirmer', '2028-03-01']];
    const fields = ['text', 'decimal', 'date'].map(kind => ({ id: randomUUID(), kind }));
    const liveFields = fields.map((field, index) => index === 1 ? { ...field, kind: 'text' } : field);
    const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 520, h: 300, text: serializeTableText(savedRows) };
    const note = { id: randomUUID(), type: 'sticky', x: 590, y: 60, w: 165, h: 115, text: 'Note de contexte de la version' };
    const savedLayout = [{ objectId: object.id, fields }];
    const seeded = await page.request.post('/api/boards/import', { data: {
      name: 'Projet avec grille typée', objects: [object, note], tableFields: savedLayout,
    } });
    expect(seeded.status()).toBe(201);
    const { board: source } = await seeded.json();
    await grantByApi(page, source.id, readerEmail, 'viewer');
    const path = boardPath(source.id);
    const fieldsPath = boardId => boardPath(boardId) + '/table-fields/' + object.id;
    const savedScene = await getJson(page, path);
    expect((await getJson(page, fieldsPath(source.id))).fields).toEqual(fields);

    const grid = await openGrid(page, source.id, object.id);
    await expect(table(grid).getByRole('columnheader')).toHaveText([/^A\s*Texte$/u, /^B\s*Décimal$/u, /^C\s*Date$/u]);
    await openBoardHistory(page);
    await button(page, 'Enregistrer une version').click();
    const saving = page.getByRole('dialog', { name: 'Enregistrer une version', exact: true });
    const versionName = 'Avant la décision budgétaire';
    await saving.getByLabel('Nom de la version', { exact: true }).fill(versionName);
    const { version } = await submit(page, saving, 'Enregistrer la version', path + '/versions');
    expect(version.revision).toBe(savedScene.revision);
    const versionPath = path + '/versions/' + version.id;
    const openPreview = button(page, 'Aperçu de la version ' + versionName);
    await expect(openPreview).toBeVisible();

    await selectFromSearch(page, /^Grille(?:\s+Grille)?$/u, { properties: true });
    await grid.getByText('Modifier les colonnes du tableau', { exact: true }).click();
    await combo(grid, 'Colonne à modifier dans le tableau').selectOption('1');
    const typeB = combo(grid, 'Type de la colonne B');
    await expect(typeB).toHaveValue('decimal');
    await typeB.selectOption('text');
    await grid.getByRole('textbox', { name: 'Nom de la colonne B', exact: true }).fill(currentRows[0][1]);
    await cell(grid, 'B2').fill(currentRows[1][1]);
    await cell(grid, 'C2').fill(currentRows[1][2]);
    await button(grid, 'Enregistrer les cellules').click();
    await expect.poll(async () => (await getJson(page, fieldsPath(source.id))).fields).toEqual(liveFields);
    await expect(liveStatus(page)).toContainText('En direct');
    const current = await getJson(page, path);
    expect(current.revision).toBe(savedScene.revision + 1);
    expect(current.objects.find(item => item.id === object.id)?.text).toBe(serializeTableText(currentRows));
    expect((await getJson(page, fieldsPath(source.id))).fields).toEqual(liveFields);
    expect((await reader.request.get(versionPath)).status()).toBe(403);

    await openBoardHistory(page);
    await openPreview.click();
    const preview = page.getByRole('dialog', { name: versionName, exact: true });
    const outline = preview.getByRole('region', { name: 'Objets de la version', exact: true });
    const contextNote = button(outline, note.text);
    await expect(contextNote).toBeVisible();
    const columns = preview.getByRole('region', { name: 'Types des colonnes enregistrés', exact: true });
    await expect(columns).toHaveCount(0);
    const gridEntry = outline.getByRole('button', { name: /Budget initial/u });
    await gridEntry.click();
    await expect(gridEntry).toHaveAttribute('aria-pressed', 'true');
    await expect(columns).toBeVisible();
    await expect(columns.locator('dt')).toHaveText([/Projet/u, /Budget initial/u, /Date prévue/u]);
    await expect(columns.locator('dd')).toHaveText(['Texte', 'Décimal', 'Date']);
    await expect(columns.getByText(currentRows[0][1], { exact: true })).toHaveCount(0);
    await contextNote.click();
    await expect(columns).toHaveCount(0);

    const frozen = await getJson(page, versionPath);
    expect(frozen.tableFields).toEqual(savedLayout);
    expect(frozen.objects).toEqual(savedScene.objects);
    await button(preview, 'Restaurer en copie privée').click();
    const restore = page.getByRole('dialog', { name: 'Restaurer en copie privée', exact: true });
    await restore.getByLabel('Nom de la copie', { exact: true }).fill('Reprise du budget initial');
    const { board: copy } = await submit(page, restore, 'Créer la copie privée', versionPath);
    expect(copy.id).not.toBe(source.id);
    await expect.poll(() => new URL(page.url()).searchParams.get('board')).toBe(copy.id);
    await expect(liveStatus(page)).toContainText('En direct');

    const copySnapshot = await getJson(page, boardPath(copy.id));
    expect(copySnapshot.members.map(member => member.userId)).toEqual([user.id]);
    expect(copySnapshot.objects).toEqual(savedScene.objects);
    expect((await reader.request.get(path)).status()).toBe(200);
    expect((await reader.request.get(boardPath(copy.id))).status()).toBe(404);
    expect((await getJson(page, fieldsPath(copy.id))).fields).toEqual(fields);
    const restored = await openGrid(page, copy.id, object.id);
    await expect(table(restored).getByRole('columnheader')).toHaveText([/^A\s*Texte$/u, /^B\s*Décimal$/u, /^C\s*Date$/u]);
    await expect(cell(restored, 'B1')).toHaveValue(savedRows[0][1]);
    await expect(cell(restored, 'B2')).toHaveValue(savedRows[1][1]);
    await expect(cell(restored, 'C2')).toHaveValue(savedRows[1][2]);
    expect((await getJson(page, fieldsPath(source.id))).fields).toEqual(liveFields);
    expect((await getJson(page, path)).revision).toBe(current.revision);
  } finally {
    await readerContext.close();
  }
});
