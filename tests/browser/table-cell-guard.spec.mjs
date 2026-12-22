import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { parseTableText, serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const initial = [
  ['Projet', 'État', 'Remarque'],
  ['Zèbre', 'Actif', 'Salle'],
  ['Éclat', 'Fermé', 'Actif hors de la colonne'],
  ['Aube', 'Actif', 'Groupe'],
  ['Équipe', 'Actif', 'À traiter'],
  ['Équipe', 'Actif', 'Deuxième avis'],
];
const originalText = serializeTableText(initial);
const originalOrder = [1, 2, 3, 4, 5, 6];
const filteredOrder = [1, 4, 5, 6, 2];
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true });
const filter = view => view.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
const dataGrid = view => view.getByRole('table', { name: 'Cellules du tableau', exact: true });
const cell = (view, address) => dataGrid(view).getByRole('textbox', { name: `Cellule ${address}`, exact: true });
const save = view => button(view, 'Enregistrer les cellules');

async function open(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(dataGrid(view)).toBeVisible();
  return view;
}

async function expectRows(view, order) {
  const cells = dataGrid(view).getByRole('textbox', { name: /^Cellule A\d+$/u });
  await expect.poll(() => cells.evaluateAll(elements => elements.map(input => input.getAttribute('aria-label'))))
    .toEqual(order.map(row => `Cellule A${row}`));
}

function withCell(rows, row, column, value) {
  return rows.map((cells, index) => index === row ? cells.map((cell, position) => position === column ? value : cell) : [...cells]);
}

test('local filter and sort preserve the source row and a rejected guarded save keeps the pending draft', async ({ page: first, browser, baseURL }) => {
  test.setTimeout(95_000);
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [second, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const [, editorEmail, readerEmail] = await Promise.all([
      registerByApi(first, 'Lina Grille'), registerByApi(second, 'Ari Grille'), registerByApi(reader, 'Sam Lecture'),
    ]);
    const object = { id: randomUUID(), type: 'table', x: 20, y: 65, w: 500, h: 300, text: originalText };
    const imported = await first.request.post('/api/boards/import', { data: { name: 'Grille de suivi', objects: [object] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(first, board.id, editorEmail, 'editor');
    await grantByApi(first, board.id, readerEmail, 'viewer');
    async function snapshot() {
      const response = await reader.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      expect(objects).toHaveLength(1);
      return { revision, object: objects[0] };
    }

    let held;
    let wasHeld = false;
    const replies = [];
    await first.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      const peer = route.connectToServer();
      route.onMessage(message => {
        const frame = JSON.parse(message.toString());
        if (!wasHeld && frame.type === 'op' && frame.op?.objectId === object.id && typeof frame.op.patch?.text === 'string') {
          wasHeld = true;
          held = { op: frame.op, release: () => peer.send(message) };
          return;
        }
        peer.send(message);
      });
      peer.onMessage(message => {
        const frame = JSON.parse(message.toString());
        if (frame.type === 'error' && frame.opId === held?.op.id) replies.push(frame.code);
        route.send(message);
      });
    });

    const [mine, theirs, readOnly] = await Promise.all([first, second, reader].map(page => open(page, board.id, object.id)));
    const baseline = await snapshot();
    expect(baseline).toEqual({ revision: 0, object });
    await expect(save(readOnly)).toHaveCount(0);
    await filter(readOnly).fill('equipe');
    const readTable = dataGrid(readOnly);
    await expect(readTable.getByText('Projet', { exact: true })).toBeVisible();
    await expect(readTable.getByText('Équipe', { exact: true })).toHaveCount(2);
    await expect(readTable.getByText('Zèbre', { exact: true })).toHaveCount(0);
    await expectRows(theirs, originalOrder);

    await filter(mine).fill('aCtIf');
    await expectRows(mine, originalOrder);
    await combo(mine, 'Colonne du filtre').selectOption('1');
    await combo(mine, 'Colonne du tri').selectOption('0');
    await combo(mine, 'Sens du tri').selectOption('desc');
    await expectRows(mine, [1, 2, 5, 6, 4]);
    await combo(mine, 'Sens du tri').selectOption('asc');
    await expectRows(mine, filteredOrder);

    const [csv] = await Promise.all([first.waitForEvent('download'), button(mine, 'Exporter en CSV').click()]);
    expect(csv.suggestedFilename()).toBe('tableau.csv');
    const exported = (await readFile(await csv.path(), 'utf8')).replace(/^\uFEFF/u, '').trimEnd().split('\r\n');
    expect(exported).toEqual(initial.map(row => row.map(value => `"${value}"`).join(',')));
    expect(await snapshot()).toEqual(baseline);

    await expect(cell(mine, 'A5')).toHaveValue('Équipe');
    await cell(mine, 'A5').fill('Zénith brouillon');
    await expectRows(mine, filteredOrder);
    await save(mine).click();
    await expect.poll(() => Boolean(held)).toBe(true);
    await expect(mine.getByRole('status').filter({ hasText: 'Enregistrement des cellules' })).toBeVisible();
    await expect(save(mine)).toBeDisabled();
    await expect(cell(mine, 'A5')).toHaveValue('Zénith brouillon');
    expect(held.op.expectedText).toBe(originalText);
    expect(parseTableText(held.op.patch.text)).toEqual(withCell(initial, 4, 0, 'Zénith brouillon'));
    expect(await snapshot()).toEqual(baseline);

    await cell(theirs, 'C2').fill('Retour commun confirmé');
    await save(theirs).click();
    const winningRows = withCell(initial, 1, 2, 'Retour commun confirmé');
    const winning = { revision: 1, object: { ...object, text: serializeTableText(winningRows) } };
    await expect.poll(snapshot).toEqual(winning);
    await expect(cell(mine, 'A5')).toHaveValue('Zénith brouillon');
    held.release();
    await expect.poll(() => replies).toEqual(['text_changed']);
    await expect(mine.getByRole('alert').filter({ hasText: 'Le tableau a changé depuis le début de votre saisie.' })).toBeVisible();
    await expect(cell(mine, 'A5')).toHaveValue('Zénith brouillon');
    await expectRows(mine, filteredOrder);
    await expect(save(mine)).toBeDisabled();
    expect(await snapshot()).toEqual(winning);

    await button(mine, 'Recharger les cellules').click();
    await expect(cell(mine, 'A5')).toHaveValue('Équipe');
    await expect(cell(mine, 'C2')).toHaveValue('Retour commun confirmé');
    await expectRows(mine, filteredOrder);
    await cell(mine, 'C5').fill('Décision confirmée');
    await save(mine).click();
    const finalRows = withCell(winningRows, 4, 2, 'Décision confirmée');
    await expect.poll(snapshot).toEqual({ revision: 2, object: { ...object, text: serializeTableText(finalRows) } });
    await expect(cell(theirs, 'C5')).toHaveValue('Décision confirmée');
    await expect(dataGrid(readOnly).getByText('Décision confirmée', { exact: true })).toBeVisible();
    await expectRows(theirs, originalOrder);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
