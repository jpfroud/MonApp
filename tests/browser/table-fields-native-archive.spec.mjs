import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { registerByApi, showBoardOptionsGroup, chooseLibraryImport, showObjectProperties } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true });
const cells = panel => panel.getByRole('table', { name: 'Cellules du tableau', exact: true });
const headings = panel => cells(panel).getByRole('columnheader');
const untypedHeadings = ['A', 'B', 'C'];
const typedHeadings = [/^A\s*Texte$/u, /^B\s*Décimal$/u, /^C\s*Date$/u];
const boardPath = id => '/api/boards/' + id;

async function openBoard(page, boardId, objectId) {
  await page.goto('/?board=' + boardId + (objectId ? '#object=' + objectId : ''));
  await expect(page.locator('#connection-status')).toContainText('En direct');
  if (objectId) await showObjectProperties(page);
}

async function openGrid(page, boardId, objectId) {
  await openBoard(page, boardId, objectId);
  const panel = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(cells(panel)).toBeVisible();
  return panel;
}

async function readBoard(page, boardId) {
  const response = await page.request.get(boardPath(boardId));
  expect(response.status()).toBe(200);
  return response.json();
}

async function readFields(page, boardId, objectId) {
  const response = await page.request.get(boardPath(boardId) + '/table-fields/' + objectId);
  expect(response.status()).toBe(200);
  return response.json();
}

async function downloadArchive(page) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Exporter');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'Exporter le tableau (JSON)').click(),
  ]);
  const filename = download.suggestedFilename();
  expect(filename).toMatch(/\.monapp\.json$/u);
  const bytes = await readFile(await download.path());
  return { filename, bytes, json: JSON.parse(bytes.toString('utf8')) };
}

async function importFile(page, file, userId) {
  await page.goto('/');
  await chooseLibraryImport(page, 'Tableau Canevif (JSON)');
  const dialog = page.getByRole('dialog', { name: 'Importer un tableau', exact: true });
  await dialog.getByLabel('Fichier JSON', { exact: true }).setInputFiles({
    name: file.filename, mimeType: 'application/json', buffer: file.bytes,
  });
  const [response] = await Promise.all([
    page.waitForResponse(item => new URL(item.url()).pathname === '/api/boards/import' && item.request().method() === 'POST'),
    button(dialog, 'Importer').click(),
  ]);
  expect(response.status()).toBe(201);
  const request = response.request();
  expect((await request.allHeaders())['x-monapp-account']).toBe(userId);
  const submitted = request.postDataJSON();
  expect(submitted.importId).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u);
  const { board } = await response.json();
  await expect.poll(() => new URL(page.url()).searchParams.get('board')).toBe(board.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return { board, submitted };
}

async function expectOriginalCells(panel, rows) {
  for (const [row, column, name] of [[0, 1, 'B1'], [1, 0, 'A2'], [1, 1, 'B2'], [1, 2, 'C2'], [2, 1, 'B3'], [2, 2, 'C3']]) {
    await expect(cells(panel).getByRole('textbox', { name: 'Cellule ' + name, exact: true })).toHaveValue(rows[row][column]);
  }
}

test('a real board JSON download and import preserve typed fields while accepting older untyped archives', async ({ page }) => {
  test.setTimeout(110_000);
  await registerByApi(page, 'Célia Archives de grille');
  const account = await page.request.get('/api/auth/me');
  expect(account.status()).toBe(200);
  const { user } = await account.json();
  const rows = [
    ['Projet', 'Montant net', 'Échéance'],
    ['Préparer « l’atelier »', '-1,25', '2024-02-29'],
    ['Bilan', '0', ''],
  ];
  const grid = { id: randomUUID(), type: 'table', x: 30, y: 55, w: 520, h: 300, text: serializeTableText(rows) };
  const plain = { id: randomUUID(), type: 'table', x: 620, y: 55, w: 340, h: 200,
    text: serializeTableText([['Notes', 'Valeurs'], ['Exemple libre', 'pas de date']]) };
  const seed = await page.request.post('/api/boards/import', { data: {
    name: 'Grilles de livraison', objects: [grid, plain],
  } });
  expect(seed.status()).toBe(201);
  const { board: original } = await seed.json();
  const baseline = await readBoard(page, original.id);

  await openBoard(page, original.id);
  const oldFile = await downloadArchive(page);
  expect(oldFile.json.objects).toEqual(baseline.objects);
  expect(oldFile.json).not.toHaveProperty('tableFields');
  expect(oldFile.json.revision).toBe(baseline.revision);

  const editor = await openGrid(page, original.id, grid.id);
  await expect(headings(editor)).toHaveText(untypedHeadings);
  await editor.getByText('Modifier les colonnes du tableau', { exact: true }).click();
  const column = combo(editor, 'Colonne à modifier dans le tableau');
  await column.selectOption('1');
  const decimal = combo(editor, 'Type de la colonne B');
  await expect(decimal).toHaveValue('text');
  await decimal.selectOption('decimal');
  await column.selectOption('2');
  await combo(editor, 'Type de la colonne C').selectOption('date');
  await button(editor, 'Enregistrer les cellules').click();

  const persisted = () => readFields(page, original.id, grid.id);
  await expect.poll(async () => (await persisted()).fields?.map(({ kind }) => kind)).toEqual(['text', 'decimal', 'date']);
  const { fields } = await persisted();
  expect(new Set(fields.map(({ id }) => id)).size).toBe(3);
  const portableFields = [{ objectId: grid.id, fields }];
  const originalWithTypes = await readBoard(page, original.id);
  expect(originalWithTypes.revision).toBe(baseline.revision + 1);
  expect(originalWithTypes.objects).toEqual(baseline.objects);

  // Reload the board without selecting the grid before exporting its saved state.
  await openBoard(page, original.id);
  const modernFile = await downloadArchive(page);
  expect(modernFile.json.revision).toBe(originalWithTypes.revision);
  expect(modernFile.json.objects).toEqual(baseline.objects);
  expect(modernFile.json.tableFields).toEqual(portableFields);
  for (const object of modernFile.json.objects) expect(object).not.toHaveProperty('tableFields');

  const { board: copy, submitted } = await importFile(page, modernFile, user.id);
  expect(copy.id).not.toBe(original.id);
  expect(submitted.tableFields).toEqual(portableFields);
  const copySnapshot = await readBoard(page, copy.id);
  expect(copySnapshot.objects).toEqual(baseline.objects);
  expect((await readFields(page, copy.id, grid.id)).fields).toEqual(fields);
  expect((await readFields(page, copy.id, plain.id)).fields).toBeNull();

  const copiedGrid = await openGrid(page, copy.id, grid.id);
  await expect(headings(copiedGrid)).toHaveText(typedHeadings);
  await expectOriginalCells(copiedGrid, rows);
  const exportedCopy = await downloadArchive(page);
  expect(exportedCopy.json.tableFields).toEqual(portableFields);
  expect(exportedCopy.json.objects).toEqual(baseline.objects);

  const { board: legacyCopy, submitted: legacyPayload } = await importFile(page, oldFile, user.id);
  expect(new Set([original.id, copy.id, legacyCopy.id]).size).toBe(3);
  expect(legacyPayload).not.toHaveProperty('tableFields');
  expect((await readBoard(page, legacyCopy.id)).objects).toEqual(baseline.objects);
  expect((await readFields(page, legacyCopy.id, grid.id)).fields).toBeNull();
  const legacyGrid = await openGrid(page, legacyCopy.id, grid.id);
  await expect(headings(legacyGrid)).toHaveText(untypedHeadings);
  await expectOriginalCells(legacyGrid, rows);
  expect((await persisted()).fields).toEqual(fields);
});
