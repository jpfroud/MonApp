import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { registerByApi, showObjectProperties } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true });
const table = panel => panel.getByRole('table', { name: 'Cellules du tableau', exact: true });
const headers = panel => table(panel).getByRole('columnheader');
const cell = (panel, address) => table(panel).getByRole('textbox', { name: 'Cellule ' + address, exact: true });
const live = page => page.locator('#connection-status');
const boardPath = id => '/api/boards/' + id;

async function readJson(page, path) {
  const response = await page.request.get(path);
  expect(response.status()).toBe(200);
  return response.json();
}

async function openGrid(page, boardId, gridId) {
  await page.goto('/?board=' + boardId + '#object=' + gridId);
  await expect(live(page)).toContainText('En direct');
  await showObjectProperties(page);
  const panel = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(table(panel)).toBeVisible();
  return panel;
}

async function reviseAmount(panel, { previousKind, nextKind, title, amount, date }) {
  await panel.getByText('Modifier les colonnes du tableau', { exact: true }).click();
  await combo(panel, 'Colonne à modifier dans le tableau').selectOption('1');
  const kind = combo(panel, 'Type de la colonne B');
  await expect(kind).toHaveValue(previousKind);
  await kind.selectOption(nextKind);
  await panel.getByRole('textbox', { name: 'Nom de la colonne B', exact: true }).fill(title);
  await cell(panel, 'B2').fill(amount);
  await cell(panel, 'C2').fill(date);
  await button(panel, 'Enregistrer les cellules').click();
}

test('the last editor leaving captures a typed grid in an automatic version and restores its fields and cells', async ({ page }) => {
  test.setTimeout(110_000);
  await registerByApi(page, 'Camille Grilles automatiques');
  const initialRows = [['Projet', 'Montant initial', 'Date prévue'], ['Préparer la revue', '2,00', '2028-02-28']];
  const capturedRows = [['Projet', 'Montant de la revue', 'Date prévue'], ['Préparer la revue', '-12,50', '2028-02-29']];
  const liveRows = [['Projet', 'Commentaire actuel', 'Date prévue'], ['Préparer la revue', 'À valider', '2028-03-01']];
  const before = ['text', 'text', 'date'].map(kind => ({ id: randomUUID(), kind }));
  const capturedFields = before.map((field, index) => index === 1 ? { ...field, kind: 'decimal' } : field);
  const grid = { id: randomUUID(), type: 'table', x: 32, y: 48, w: 520, h: 294, text: serializeTableText(initialRows) };
  const response = await page.request.post('/api/boards/import', { data: {
    name: 'Budget à versionner automatiquement', objects: [grid], tableFields: [{ objectId: grid.id, fields: before }],
  } });
  expect(response.status()).toBe(201);
  const { board: source } = await response.json();
  const path = boardPath(source.id);
  const fieldsPath = id => boardPath(id) + '/table-fields/' + grid.id;
  const versions = async () => (await readJson(page, path + '/versions')).versions;
  const baseline = await readJson(page, path);
  expect(await versions()).toEqual([]);

  const editing = await openGrid(page, source.id, grid.id);
  await reviseAmount(editing, { previousKind: 'text', nextKind: 'decimal', title: capturedRows[0][1],
    amount: capturedRows[1][1], date: capturedRows[1][2] });
  await expect.poll(async () => (await readJson(page, fieldsPath(source.id))).fields).toEqual(capturedFields);
  await expect(live(page)).toContainText('En direct');
  const capturedScene = await readJson(page, path);
  expect(capturedScene.revision).toBe(baseline.revision + 1);
  expect(capturedScene.objects).toEqual([{ ...grid, text: serializeTableText(capturedRows) }]);
  expect(await versions()).toEqual([]);

  await page.locator('.home-mark').click();
  await expect(page.getByRole('heading', { name: 'Mes tableaux', exact: true })).toBeVisible();
  await expect.poll(async () => (await versions()).filter(version => version.kind === 'automatic'),
    { timeout: 15_000 }).toMatchObject([{ revision: capturedScene.revision, objectCount: 1 }]);
  const [automatic] = await versions();
  const versionPath = path + '/versions/' + automatic.id;
  const frozen = await readJson(page, versionPath);
  expect(frozen).toMatchObject({ version: automatic, objects: capturedScene.objects,
    tableFields: [{ objectId: grid.id, fields: capturedFields }] });

  const reopened = await openGrid(page, source.id, grid.id);
  await reviseAmount(reopened, { previousKind: 'decimal', nextKind: 'text', title: liveRows[0][1],
    amount: liveRows[1][1], date: liveRows[1][2] });
  await expect.poll(async () => (await readJson(page, fieldsPath(source.id))).fields).toEqual(before);
  await expect(live(page)).toContainText('En direct');
  const current = await readJson(page, path);
  expect(current.revision).toBe(capturedScene.revision + 1);
  expect(current.objects[0].text).toBe(serializeTableText(liveRows));

  await button(page, 'Options du tableau').click();
  await button(page.locator('#board-options-panel'), 'Historique').click();
  await combo(page, 'Afficher').selectOption('automatic');
  await button(page, 'Aperçu de la version ' + automatic.name).click();
  const preview = page.getByRole('dialog', { name: automatic.name, exact: true });
  const outline = preview.getByRole('region', { name: 'Objets de la version', exact: true });
  const types = preview.getByRole('region', { name: 'Types des colonnes enregistrés', exact: true });
  await outline.getByRole('button', { name: /Montant de la revue/u }).click();
  await expect(types.locator('dt')).toHaveText(capturedRows[0]);
  await expect(types.locator('dd')).toHaveText(['Texte', 'Décimal', 'Date']);
  expect(await readJson(page, versionPath)).toEqual(frozen);

  await button(preview, 'Restaurer en copie privée').click();
  const restore = page.getByRole('dialog', { name: 'Restaurer en copie privée', exact: true });
  await restore.getByLabel('Nom de la copie', { exact: true }).fill('Copie du budget de la revue');
  const [restored] = await Promise.all([
    page.waitForResponse(item => new URL(item.url()).pathname === versionPath && item.request().method() === 'POST'),
    button(restore, 'Créer la copie privée').click(),
  ]);
  expect(restored.status()).toBe(201);
  const { board: copy } = await restored.json();
  expect(copy.id).not.toBe(source.id);
  await expect.poll(() => new URL(page.url()).searchParams.get('board')).toBe(copy.id);
  await expect(live(page)).toContainText('En direct');
  const copySnapshot = await readJson(page, boardPath(copy.id));
  expect(copySnapshot.revision).toBe(0);
  expect(copySnapshot.objects).toEqual(capturedScene.objects);
  expect((await readJson(page, fieldsPath(copy.id))).fields).toEqual(capturedFields);

  const copiedGrid = await openGrid(page, copy.id, grid.id);
  await expect(headers(copiedGrid)).toHaveText([/^A\s*Texte$/u, /^B\s*Décimal$/u, /^C\s*Date$/u]);
  await expect(cell(copiedGrid, 'B1')).toHaveValue(capturedRows[0][1]);
  await expect(cell(copiedGrid, 'B2')).toHaveValue(capturedRows[1][1]);
  await expect(cell(copiedGrid, 'C2')).toHaveValue(capturedRows[1][2]);
  expect((await readJson(page, path)).objects).toEqual(current.objects);
});
