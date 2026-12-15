import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { decodeBoardChart } from '../../server/board-chart.mjs';
import { serializeTableText } from '../../src/table.ts';
import { createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup, expectedDownloadFilename } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const chartDialog = view => view.getByRole('dialog', { name: 'Graphique', exact: true });
const titleField = scope => scope.getByRole('textbox', { name: 'Titre du graphique', exact: true });
const kindField = scope => scope.getByRole('combobox', { name: 'Type de graphique', exact: true });
const labelField = (scope, index) => scope.getByRole('textbox', { name: `Catégorie ${index}`, exact: true });
const valueField = (scope, index) => scope.getByRole('textbox', { name: `Valeur ${index}`, exact: true });
const properties = view => view.getByRole('complementary', { name: 'Propriétés', exact: true });

async function openBoard(view, boardId, objectId) {
  await view.goto(`/?board=${boardId}${objectId ? `#object=${objectId}` : ''}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
}

async function snapshot(view, boardId) {
  const response = await view.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  return response.json();
}

async function download(view, trigger) {
  const [file] = await Promise.all([view.waitForEvent('download'), trigger.click()]);
  return { name: file.suggestedFilename(), content: await readFile(await file.path(), 'utf8') };
}

async function exportBoard(view, name) {
  await button(view, 'Options du tableau').click();
  await showBoardOptionsGroup(view, 'Exporter');
  return download(view, button(view, name));
}

async function addRow(editor, index, label, value) {
  await button(editor, 'Ajouter une ligne').press('Enter');
  await expect(labelField(editor, index)).toBeFocused();
  await labelField(editor, index).fill(label);
  await valueField(editor, index).fill(value);
}

test('a placed chart shares signed values with a reader and preserves safe portable exports', async ({ browserName, page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Lou Analyste'), registerByApi(reader, 'Éli Lecteur')]);
    const boardId = await createBoardByApi(page, 'Budget de l’atelier');
    await grantByApi(page, boardId, email, 'viewer');
    await openBoard(page, boardId);

    const canvas = page.getByTestId('board-canvas');
    await canvas.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Palette de commandes', exact: true });
    await palette.getByRole('searchbox', { name: 'Rechercher une commande', exact: true }).fill('Graphique');
    await button(palette, 'Graphique').click();
    const area = await canvas.boundingBox();
    expect(area).toBeTruthy();
    await canvas.click({ position: { x: Math.round(area.width * .22), y: Math.round(area.height * .23) } });
    const editor = chartDialog(page);
    await expect(titleField(editor)).toBeFocused();
    await expect.poll(async () => (await snapshot(page, boardId)).objects).toMatchObject([{ type: 'chart' }]);

    const title = 'Budget des essais';
    const series = '@Budget';
    const formulaLabel = ' =1+1';
    await titleField(editor).fill(title);
    await editor.getByRole('textbox', { name: 'Nom de la série', exact: true }).fill(series);
    await editor.getByRole('textbox', { name: 'Unité', exact: true }).fill('€');
    await addRow(editor, 1, formulaLabel, '-3,5');
    await addRow(editor, 2, 'Relance', '+8.125');
    await kindField(editor).selectOption('pie');
    await expect(valueField(editor, 1)).toHaveAttribute('aria-invalid', 'true');
    await expect(editor.getByText('Un secteur doit avoir une valeur positive ou nulle.', { exact: true })).toBeVisible();
    await expect(button(editor, 'Enregistrer le graphique')).toBeDisabled();
    await kindField(editor).selectOption('line');
    await expect(valueField(editor, 1)).toHaveAttribute('aria-invalid', 'false');
    await expect(button(editor, 'Enregistrer le graphique')).toBeEnabled();
    await valueField(editor, 2).press('Control+Enter');
    await expect(editor).toHaveCount(0);

    const committed = await snapshot(page, boardId);
    expect(committed.objects).toHaveLength(1);
    const [object] = committed.objects;
    const expectedChart = { kind: 'line', title, series, unit: '€', rows: [
      { label: formulaLabel, value: -3.5 }, { label: 'Relance', value: 8.125 },
    ] };
    expect(decodeBoardChart(object.text)).toEqual(expectedChart);

    await openBoard(reader, boardId, object.id);
    await button(properties(reader), 'Lire le graphique').click();
    const readonly = chartDialog(reader);
    await expect(readonly.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const preview = readonly.getByRole('region', { name: 'Aperçu du graphique', exact: true });
    await expect(preview).toBeVisible();
    await expect(preview.locator('svg, canvas')).toBeVisible();
    const data = readonly.getByRole('table', { name: 'Données du graphique', exact: true });
    await expect(data.getByRole('cell', { name: '-3,5', exact: true })).toBeVisible();
    await expect(data.getByRole('cell', { name: '8,125', exact: true })).toBeVisible();
    await expect(labelField(readonly, 1)).toHaveCount(0);
    await expect(button(readonly, 'Enregistrer le graphique')).toHaveCount(0);

    const csv = await download(reader, button(readonly, 'Exporter en CSV'));
    expect(csv.name).toBe(expectedDownloadFilename(`${title}.csv`, browserName));
    expect(csv.content).toBe(`\uFEFF"Catégorie","'${series} (€)"\r\n"'${formulaLabel}",-3.5\r\n"Relance",8.125\r\n`);
    const portable = await exportBoard(page, 'Exporter le tableau (JSON)');
    const archive = JSON.parse(portable.content);
    expect(archive).toMatchObject({ revision: committed.revision, objects: [{ id: object.id, type: 'chart', text: object.text }] });
    expect(decodeBoardChart(archive.objects[0].text)).toEqual(expectedChart);

    const svg = await exportBoard(page, 'Exporter en SVG');
    const drawing = await page.evaluate(source => {
      const parsed = new DOMParser().parseFromString(source, 'image/svg+xml');
      return { valid: !parsed.querySelector('parsererror'), labels: [...parsed.querySelectorAll('text')].map(text => text.textContent), points: parsed.querySelectorAll('circle').length };
    }, svg.content);
    expect(drawing).toMatchObject({ valid: true, labels: expect.arrayContaining([title, 'Relance']), points: 2 });
  } finally {
    await context.close();
  }
});

test('grid conversion rejects an invalid column before making an independent chart', async ({ page }) => {
  await registerByApi(page, 'Lou Analyste');
  const rows = [
    ['Commentaire', 'Libellé', 'Écart'],
    ['Pas un nombre', 'Avant crise', '-3,5'],
    ['12', 'Reprise', '9.125'],
  ];
  const grid = { id: randomUUID(), type: 'table', x: 40, y: 50, w: 340, h: 180, text: serializeTableText(rows) };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Conversion de la grille', objects: [grid] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const before = await snapshot(page, board.id);
  await openBoard(page, board.id, grid.id);
  await button(properties(page), 'Créer un graphique depuis la grille').click();
  const converter = page.getByRole('dialog', { name: 'Graphique depuis la grille', exact: true });
  await expect(converter.getByRole('checkbox', { name: 'La première ligne contient les en-têtes', exact: true })).toBeChecked();
  const categories = converter.getByRole('combobox', { name: 'Colonne des catégories', exact: true });
  const values = converter.getByRole('combobox', { name: 'Colonne des valeurs', exact: true });
  await categories.selectOption('1');
  await values.selectOption('0');
  await button(converter, 'Créer le graphique').click();
  await expect(converter.getByRole('alert').getByText(/^Ligne 2, colonne A/u)).toBeVisible();
  const rejected = await snapshot(page, board.id);
  expect(rejected.revision).toBe(before.revision);
  expect(rejected.objects).toEqual(before.objects);

  await values.selectOption('2');
  await button(converter, 'Créer le graphique').click();
  await expect(converter).toHaveCount(0);
  const editor = chartDialog(page);
  await expect(kindField(editor)).toHaveValue('bar');
  await expect(labelField(editor, 1)).toHaveValue('Avant crise');
  await expect(valueField(editor, 1)).toHaveValue('-3.5');
  await expect(editor.getByRole('textbox', { name: 'Nom de la série', exact: true })).toHaveValue('Écart');
  const expected = { kind: 'bar', title: '', series: 'Écart', unit: '', rows: [
    { label: 'Avant crise', value: -3.5 }, { label: 'Reprise', value: 9.125 },
  ] };
  await expect.poll(async () => {
    const saved = await snapshot(page, board.id);
    return {
      revision: saved.revision, original: saved.objects.find(object => object.id === grid.id),
      charts: saved.objects.filter(object => object.type === 'chart').map(object => decodeBoardChart(object.text)),
    };
  }).toEqual({ revision: before.revision + 1, original: before.objects[0], charts: [expected] });
});
