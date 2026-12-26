import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const initial = [
  ['Projet', 'Code', 'Valeur', 'Équipe'],
  ['Zèbre', 'Phase alpha', '9', 'Sud'],
  ['Clair', 'Phase bêta', '11', 'Nord'],
  ['Aube', 'Phase alpha', '2', 'Nord'],
  ['Pointe', 'Phase alpha', '12', 'Sud'],
  ['Phase alpha', 'Hors lot', '7', 'Nord'],
];
const originalText = serializeTableText(initial);
const finalText = serializeTableText(initial.map((row, index) => index === 3 ? [row[0], row[1], row[2], 'Ouest'] : row));

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true });
const grid = view => view.getByRole('table', { name: 'Cellules du tableau', exact: true });
const headings = view => grid(view).getByRole('columnheader');
const visibility = (view, column) => view.getByRole('checkbox', { name: `Afficher la colonne ${column}`, exact: true });
const showAll = view => button(view, 'Tout réafficher');
const cell = (view, address) => grid(view).getByRole('textbox', { name: `Cellule ${address}`, exact: true });
const group = (view, name) => button(grid(view), `Groupe « ${name} »`);
const save = view => button(view, 'Enregistrer les cellules');

async function openSettings(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(grid(view)).toBeVisible();
  await view.getByText('Colonnes affichées', { exact: true }).click();
  await expect(visibility(view, 'A')).toBeVisible();
  return view;
}

async function expectColumnRows(view, column, numbers) {
  const pattern = new RegExp(`^Cellule ${column}\\d+$`, 'u');
  const inputs = grid(view).getByRole('textbox', { name: pattern });
  await expect.poll(() => inputs.evaluateAll(cells => cells.map(cell => cell.getAttribute('aria-label'))))
    .toEqual(numbers.map(number => `Cellule ${column}${number}`));
}

test('column visibility and display order preserve canonical cells, filters, groups and CSV', async ({ page, browser, baseURL }) => {
  test.setTimeout(115_000);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Alix Organise'), registerByApi(reader, 'Nour Consulte')]);
    const object = { id: randomUUID(), type: 'table', x: 25, y: 40, w: 540, h: 310, text: originalText };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Colonnes de suivi', objects: [object] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');

    const sent = [];
    const observe = (tab, actor) => tab.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      const peer = route.connectToServer();
      route.onMessage(message => {
        const frame = JSON.parse(message.toString());
        if (frame.type?.startsWith('op')) sent.push({ actor, frame });
        peer.send(message);
      });
      peer.onMessage(message => route.send(message));
    });
    await Promise.all([observe(page, 'writer'), observe(reader, 'reader')]);
    async function snapshot() {
      const response = await reader.request.get(`/api/boards/${board.id}`);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    }
    const scene = (revision, text) => ({ revision, objects: [{ ...object, text }] });
    const [edit, readOnly] = await Promise.all([openSettings(page, board.id, object.id), openSettings(reader, board.id, object.id)]);
    await expect(headings(edit)).toHaveText(['A', 'B', 'C', 'D']);
    await expect(headings(readOnly)).toHaveText(['A', 'B', 'C', 'D']);
    await expect(save(readOnly)).toHaveCount(0);

    await visibility(edit, 'B').uncheck();
    await expect(headings(edit)).toHaveText(['A', 'C', 'D']);
    await expect(cell(edit, 'B4')).toHaveCount(0);
    await expect(headings(readOnly)).toHaveText(['A', 'B', 'C', 'D']);
    await button(edit, 'Monter la colonne D').click();
    await expect(headings(edit)).toHaveText(['A', 'D', 'C']);
    await expect(visibility(edit, 'B')).not.toBeChecked();

    await combo(edit, 'Colonne du filtre').selectOption('1');
    await edit.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true }).fill('phase alpha');
    await combo(edit, 'Colonne du tri').selectOption('2');
    await combo(edit, 'Sens du tri').selectOption('desc');
    await expectColumnRows(edit, 'A', [1, 5, 2, 4]);
    await expect(grid(edit).getByRole('columnheader', { name: 'C', exact: true })).toHaveAttribute('aria-sort', 'descending');
    await combo(edit, 'Grouper les lignes').selectOption('3');
    await expect(group(edit, 'Sud')).toContainText('2 lignes');
    await expect(group(edit, 'Nord')).toContainText('1 ligne');
    await expect(cell(edit, 'A6')).toHaveCount(0);
    await expect(cell(edit, 'A4')).toHaveValue('Aube');
    await expect(cell(edit, 'D4')).toHaveValue('Nord');
    await expect(cell(edit, 'C4')).toHaveValue('2');

    await visibility(readOnly, 'C').uncheck();
    await expect(headings(readOnly)).toHaveText(['A', 'B', 'D']);
    await expect(headings(edit)).toHaveText(['A', 'D', 'C']);
    const [download] = await Promise.all([page.waitForEvent('download'), button(edit, 'Exporter en CSV').click()]);
    expect(download.suggestedFilename()).toBe('tableau.csv');
    const csv = (await readFile(await download.path(), 'utf8')).replace(/^\uFEFF/u, '').trimEnd().split('\r\n');
    expect(csv).toEqual(initial.map(row => row.map(value => `"${value}"`).join(',')));
    expect(await snapshot()).toEqual(scene(0, originalText));
    expect(sent).toHaveLength(0);

    await cell(edit, 'D4').fill('Ouest');
    await expect(group(edit, 'Nord')).toContainText('1 ligne');
    await expect(group(edit, 'Ouest')).toHaveCount(0);
    await expect(grid(readOnly).getByRole('cell', { name: 'Ouest', exact: true })).toHaveCount(0);
    expect(await snapshot()).toEqual(scene(0, originalText));
    expect(sent).toHaveLength(0);

    await save(edit).click();
    await expect(edit.getByRole('status').filter({ hasText: 'Cellules enregistrées.' })).toBeVisible();
    await expect(group(edit, 'Ouest')).toContainText('1 ligne');
    await expect(group(edit, 'Nord')).toHaveCount(0);
    const readRow = grid(readOnly).getByRole('row').filter({ has: reader.getByRole('cell', { name: 'Aube', exact: true }) });
    await expect(readRow.getByRole('cell', { name: 'Ouest', exact: true })).toBeVisible();
    await expect(readRow.getByRole('cell', { name: 'Phase alpha', exact: true })).toBeVisible();
    await showAll(readOnly).click();
    await expect(headings(readOnly)).toHaveText(['A', 'B', 'C', 'D']);
    await expect(readRow.getByRole('cell', { name: '2', exact: true })).toBeVisible();

    await visibility(edit, 'A').uncheck();
    await visibility(edit, 'C').uncheck();
    await expect(headings(edit)).toHaveText(['D']);
    await expect(visibility(edit, 'D')).toBeChecked();
    await expect(visibility(edit, 'D')).toBeDisabled();
    await expect(combo(edit, 'Colonne du filtre')).toHaveValue('1');
    await expect(combo(edit, 'Colonne du tri')).toHaveValue('2');
    await expect(combo(edit, 'Grouper les lignes')).toHaveValue('3');
    await expectColumnRows(edit, 'D', [1, 5, 2, 4]);
    await showAll(edit).click();
    await expect(headings(edit)).toHaveText(['A', 'B', 'D', 'C']);
    await expect(cell(edit, 'B4')).toHaveValue('Phase alpha');
    await expect(cell(edit, 'D4')).toHaveValue('Ouest');
    await expect(cell(edit, 'C4')).toHaveValue('2');
    await expect.poll(snapshot).toEqual(scene(1, finalText));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ actor: 'writer', frame: {
      type: 'op', op: { kind: 'update', objectId: object.id, expectedText: originalText, patch: { text: finalText } },
    } });
  } finally {
    await context.close();
  }
});
