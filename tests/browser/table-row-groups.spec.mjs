import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const initial = [
  ['Dossier', 'État', 'Montant', 'Piste'],
  ['Zèbre pilote', 'En cours', '1', 'Nord'],
  ['Clair', 'Fermé', '100', 'Nord'],
  ['Aube pilote', ' En cours ', '2', 'Sud'],
  ['Blanc pilote', '   ', '3', 'Nord'],
  ['Éclat pilote', 'en cours', '4', 'Sud'],
  ['Cap pilote', 'Fermé', '5', 'Sud'],
  ['Vide pilote', '', '6', 'Nord'],
];
const originalText = serializeTableText(initial);
const updatedText = serializeTableText(initial.map((row, index) => index === 3 ? [row[0], 'Validé', row[2], row[3]] : row));

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true });
const checkbox = (scope, name) => scope.getByRole('checkbox', { name, exact: true });
const grid = view => view.getByRole('table', { name: 'Cellules du tableau', exact: true });
const groupBy = view => combo(view, 'Grouper les lignes');
const group = (view, key) => button(grid(view), key === null ? 'Groupe Sans valeur' : `Groupe « ${key} »`);
const rowCheckbox = (view, number) => checkbox(grid(view), `Sélectionner la ligne ${number}`);
const cell = (view, address) => grid(view).getByRole('textbox', { name: `Cellule ${address}`, exact: true });
const actions = view => view.getByRole('group', { name: 'Actions sur les lignes sélectionnées', exact: true });
const visibleSum = view => view.getByLabel('Résultat de la colonne C', { exact: true });
const save = view => button(view, 'Enregistrer les cellules');

async function open(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(grid(view)).toBeVisible();
  return view;
}

async function showPilotRows(view) {
  await combo(view, 'Colonne du filtre').selectOption('0');
  await view.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true }).fill('pilote');
  await combo(view, 'Colonne du tri').selectOption('2');
  await combo(view, 'Sens du tri').selectOption('desc');
}

async function sumVisibleRows(view) {
  await view.getByText('Calculs de colonnes', { exact: true }).click();
  await combo(view, 'Calcul de la colonne C').selectOption('sum');
}

async function expectOrder(view, numbers) {
  const firstColumn = grid(view).getByRole('textbox', { name: /^Cellule A\d+$/u });
  await expect.poll(() => firstColumn.evaluateAll(cells => cells.map(cell => cell.getAttribute('aria-label'))))
    .toEqual(numbers.map(number => `Cellule A${number}`));
}

test('row grouping is local, folding limits visible selections and calculations, and committed data regroups by its new value', async ({ page, browser, baseURL }) => {
  test.setTimeout(115_000);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Maé Organise'), registerByApi(reader, 'Nour Consulte')]);
    const object = { id: randomUUID(), type: 'table', x: 25, y: 50, w: 540, h: 310, text: originalText };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Dossiers à grouper', objects: [object] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');

    const sent = [];
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      const peer = route.connectToServer();
      route.onMessage(message => {
        const frame = JSON.parse(message.toString());
        if (frame.type?.startsWith('op')) sent.push(frame);
        peer.send(message);
      });
      peer.onMessage(message => route.send(message));
    });
    async function snapshot() {
      const response = await reader.request.get(`/api/boards/${board.id}`);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    }
    const scene = (revision, text) => ({ revision, objects: [{ ...object, text }] });
    const [edit, readOnly] = await Promise.all([open(page, board.id, object.id), open(reader, board.id, object.id)]);
    await expectOrder(edit, [1, 2, 3, 4, 5, 6, 7, 8]);
    await expect(groupBy(edit)).toHaveValue('');
    await expect(groupBy(readOnly)).toHaveValue('');

    await Promise.all([showPilotRows(edit), showPilotRows(readOnly)]);
    await expectOrder(edit, [1, 8, 7, 6, 5, 4, 2]);
    await groupBy(edit).selectOption('1');
    await expect(groupBy(readOnly)).toHaveValue('');
    await groupBy(readOnly).selectOption('1');
    await expect(group(edit, 'En cours')).toContainText('2 lignes');
    await expect(group(edit, 'en cours')).toContainText('1 ligne');
    await expect(group(edit, 'Fermé')).toContainText('1 ligne');
    await expect(group(edit, null)).toContainText('2 lignes');
    await expect(group(readOnly, 'En cours')).toHaveAttribute('aria-expanded', 'true');
    await expect(group(readOnly, null)).toBeVisible();
    await expect(readOnly.getByRole('checkbox')).toHaveCount(0);
    await expect(actions(readOnly)).toHaveCount(0);
    await expect(save(readOnly)).toHaveCount(0);

    await Promise.all([sumVisibleRows(edit), sumVisibleRows(readOnly)]);
    await expect(visibleSum(edit)).toHaveText('21');
    await expect(visibleSum(readOnly)).toHaveText('21');
    await rowCheckbox(edit, 2).check();
    await rowCheckbox(edit, 5).check();
    await expect(actions(edit)).toContainText('2 lignes sélectionnées');
    await group(edit, 'En cours').press('Enter');
    await expect(group(edit, 'En cours')).toHaveAttribute('aria-expanded', 'false');
    await expect(cell(edit, 'A2')).toHaveCount(0);
    await expect(cell(edit, 'A4')).toHaveCount(0);
    await expect(rowCheckbox(edit, 5)).toBeChecked();
    await expect(actions(edit)).toContainText('1 ligne sélectionnée');
    await expect(visibleSum(edit)).toHaveText('18');
    await expect(visibleSum(readOnly)).toHaveText('21');

    await checkbox(edit, 'Sélectionner les lignes visibles').check();
    await expect(actions(edit)).toContainText('4 lignes sélectionnées');
    await group(edit, 'En cours').click();
    await expect(group(edit, 'En cours')).toHaveAttribute('aria-expanded', 'true');
    await expect(rowCheckbox(edit, 2)).not.toBeChecked();
    await expect(rowCheckbox(edit, 4)).not.toBeChecked();
    await expect(rowCheckbox(edit, 5)).toBeChecked();
    await expect(visibleSum(edit)).toHaveText('21');
    await group(readOnly, null).click();
    await expect(group(readOnly, null)).toHaveAttribute('aria-expanded', 'false');
    await expect(visibleSum(readOnly)).toHaveText('12');
    await expect(visibleSum(edit)).toHaveText('21');
    await group(readOnly, null).click();
    await expect(visibleSum(readOnly)).toHaveText('21');

    await groupBy(edit).selectOption('3');
    await expect(actions(edit)).toHaveCount(0);
    await expect(group(edit, 'Nord')).toHaveAttribute('aria-expanded', 'true');
    await expect(group(edit, 'Sud')).toBeVisible();
    await expect(group(edit, 'En cours')).toHaveCount(0);
    await groupBy(edit).selectOption('');
    await expect(group(edit, 'Nord')).toHaveCount(0);
    await expectOrder(edit, [1, 8, 7, 6, 5, 4, 2]);
    await groupBy(edit).selectOption('1');
    await expect(group(edit, 'En cours')).toHaveAttribute('aria-expanded', 'true');

    const [download] = await Promise.all([page.waitForEvent('download'), button(edit, 'Exporter en CSV').click()]);
    expect(download.suggestedFilename()).toBe('tableau.csv');
    const csv = (await readFile(await download.path(), 'utf8')).replace(/^\uFEFF/u, '').trimEnd().split('\r\n');
    expect(csv).toEqual(initial.map(row => row.map(value => `"${value}"`).join(',')));
    expect(await snapshot()).toEqual(scene(0, originalText));
    expect(sent).toHaveLength(0);

    await expect(cell(edit, 'B4')).toHaveValue(' En cours ');
    await cell(edit, 'B4').fill('Validé');
    await expect(group(edit, 'En cours')).toContainText('2 lignes');
    await expect(group(edit, 'Validé')).toHaveCount(0);
    await expect(group(readOnly, 'Validé')).toHaveCount(0);
    expect(await snapshot()).toEqual(scene(0, originalText));
    expect(sent).toHaveLength(0);

    await save(edit).click();
    await expect(edit.getByRole('status').filter({ hasText: 'Cellules enregistrées.' })).toBeVisible();
    await expect(group(edit, 'Validé')).toContainText('1 ligne');
    await expect(group(edit, 'En cours')).toContainText('1 ligne');
    await expect(group(readOnly, 'Validé')).toContainText('1 ligne');
    await expect(group(readOnly, 'En cours')).toContainText('1 ligne');
    await expect(cell(edit, 'A4')).toHaveValue('Aube pilote');
    await expect(visibleSum(edit)).toHaveText('21');
    await expect.poll(snapshot).toEqual(scene(1, updatedText));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'op', op: {
      kind: 'update', objectId: object.id, expectedText: originalText, patch: { text: updatedText },
    } });
  } finally {
    await context.close();
  }
});
