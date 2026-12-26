import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const initial = [
  ['Cohorte', '99'],
  ['Équipe pilote', '0,1'],
  ['Équipe pilote', '0.2'],
  ['Équipe pilote', '0'],
  ['Équipe pilote', ''],
  ['Équipe pilote', 'Non chiffré'],
  ['Autre groupe', '100'],
];
const originalText = serializeTableText(initial);
const edited = initial.map((row, index) => index === 2 ? [row[0], '0,3'] : row);
const editedText = serializeTableText(edited);

const button = (view, name) => view.getByRole('button', { name, exact: true });
const combo = (view, name) => view.getByRole('combobox', { name, exact: true });
const filter = view => view.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
const calculation = view => combo(view, 'Calcul de la colonne B');
const result = view => view.getByLabel('Résultat de la colonne B', { exact: true });
const rounded = view => view.getByText('Moyenne arrondie', { exact: true });
const grid = view => view.getByRole('table', { name: 'Cellules du tableau', exact: true });
const save = view => button(view, 'Enregistrer les cellules');

async function open(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(grid(view)).toBeVisible();
  await view.getByText('Calculs de colonnes', { exact: true }).click();
  await expect(calculation(view)).toBeVisible();
  return view;
}

async function onlyPilotRows(view) {
  await combo(view, 'Colonne du filtre').selectOption('0');
  await filter(view).fill('equipe pilote');
}

test('column calculations use the visible data and follow a locally drafted and then published edit', async ({ page, browser, baseURL }) => {
  test.setTimeout(100_000);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Alix Calcule'), registerByApi(reader, 'Nour Consulte')]);
    const object = { id: randomUUID(), type: 'table', x: 25, y: 50, w: 490, h: 275, text: originalText };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Synthèse des mesures décimales', objects: [object] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');

    const outgoing = [];
    async function observeWrites(tab) {
      await tab.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
        const peer = route.connectToServer();
        route.onMessage(message => {
          const frame = JSON.parse(message.toString());
          if (frame.type?.startsWith('op')) outgoing.push({ from: tab === page ? 'editor' : 'reader', frame });
          peer.send(message);
        });
        peer.onMessage(message => route.send(message));
      });
    }
    await Promise.all([observeWrites(page), observeWrites(reader)]);
    async function snapshot() {
      const response = await reader.request.get(`/api/boards/${board.id}`);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    }
    const scene = (revision, text) => ({ revision, objects: [{ ...object, text }] });
    const [writeView, readView] = await Promise.all([open(page, board.id, object.id), open(reader, board.id, object.id)]);
    await expect(save(readView)).toHaveCount(0);
    await expect(calculation(writeView)).toHaveValue('');
    await expect(calculation(readView)).toHaveValue('');

    await onlyPilotRows(writeView);
    await calculation(writeView).selectOption('sum');
    await expect(result(writeView)).toHaveText('0,3');
    await calculation(readView).selectOption('sum');
    await expect(result(readView)).toHaveText('100,3');
    await expect(filter(readView)).toHaveValue('');
    await onlyPilotRows(readView);
    await expect(result(readView)).toHaveText('0,3');
    await expect(grid(readView).getByText('99', { exact: true })).toBeVisible();
    await expect(grid(readView).getByText('Autre groupe', { exact: true })).toHaveCount(0);
    await expect(grid(readView).getByText('Non chiffré', { exact: true })).toBeVisible();

    await calculation(writeView).selectOption('count');
    await expect(result(writeView)).toHaveText('4');
    await calculation(writeView).selectOption('min');
    await expect(result(writeView)).toHaveText('0');
    await calculation(writeView).selectOption('max');
    await expect(result(writeView)).toHaveText('0,2');
    await calculation(writeView).selectOption('average');
    await expect(result(writeView)).toHaveText('0,1');
    await expect(rounded(writeView)).toHaveCount(0);
    await filter(writeView).fill('Sans ligne correspondante');
    await expect(result(writeView)).toHaveText('Aucune valeur numérique');
    await filter(writeView).fill('equipe pilote');
    await expect(result(writeView)).toHaveText('0,1');

    const [download] = await Promise.all([reader.waitForEvent('download'), button(readView, 'Exporter en CSV').click()]);
    expect(download.suggestedFilename()).toBe('tableau.csv');
    const csv = (await readFile(await download.path(), 'utf8')).replace(/^\uFEFF/u, '').trimEnd().split('\r\n');
    expect(csv).toEqual(initial.map(row => row.map(value => `"${value}"`).join(',')));
    expect(await snapshot()).toEqual(scene(0, originalText));
    expect(outgoing).toHaveLength(0);

    const amount = grid(writeView).getByRole('textbox', { name: 'Cellule B3', exact: true });
    await expect(amount).toHaveValue('0.2');
    await amount.fill('0,3');
    await expect(result(writeView)).toContainText('0,1333333333333');
    await expect(rounded(writeView)).toBeVisible();
    await expect(result(readView)).toHaveText('0,3');
    expect(await snapshot()).toEqual(scene(0, originalText));
    expect(outgoing).toHaveLength(0);

    await save(writeView).click();
    await expect(writeView.getByRole('status').filter({ hasText: 'Cellules enregistrées.' })).toBeVisible();
    await expect(result(readView)).toHaveText('0,4');
    await expect(calculation(readView)).toHaveValue('sum');
    await expect(calculation(writeView)).toHaveValue('average');
    await expect(rounded(writeView)).toBeVisible();
    await expect.poll(snapshot).toEqual(scene(1, editedText));
    expect(outgoing).toHaveLength(1);
    expect(outgoing[0]).toMatchObject({ from: 'editor', frame: {
      type: 'op', op: { kind: 'update', objectId: object.id, expectedText: originalText, patch: { text: editedText } },
    } });
  } finally {
    await context.close();
  }
});
