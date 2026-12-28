import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const initial = [
  ['Projet', 'État', 'Remarque'],
  ['Zèbre', 'Actif', 'Salle'],
  ['Éclat', 'Fermé', 'Actif hors de la colonne'],
  ['Aube', 'Actif', 'Groupe'],
  ['Équipe', 'Actif', 'Premier avis'],
  ['Équipe', 'Actif', 'Deuxième avis'],
];
const originalText = serializeTableText(initial);
const newValue = 'Décision groupée';
const edited = initial.map((row, index) => [1, 3, 5].includes(index) ? [row[0], row[1], newValue] : row);
const duplicated = [...edited, edited[1], edited[3], edited[5]];
const finalRows = duplicated.filter((_, index) => index !== 3 && index !== 6);
const finalText = serializeTableText(finalRows);

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true });
const checkbox = (scope, name) => scope.getByRole('checkbox', { name, exact: true });
const filter = view => view.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
const grid = view => view.getByRole('table', { name: 'Cellules du tableau', exact: true });
const rowCheckbox = (view, number) => checkbox(grid(view), `Sélectionner la ligne ${number}`);
const selectVisible = view => checkbox(view, 'Sélectionner les lignes visibles');
const actions = view => view.getByRole('group', { name: 'Actions sur les lignes sélectionnées', exact: true });
const save = view => button(view, 'Enregistrer les cellules');

async function openGrid(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(grid(view)).toBeVisible();
  return view;
}

async function expectRowOrder(view, numbers) {
  const firstColumn = grid(view).getByRole('textbox', { name: /^Cellule A\d+$/u });
  await expect.poll(() => firstColumn.evaluateAll(cells => cells.map(cell => cell.getAttribute('aria-label'))))
    .toEqual(numbers.map(number => `Cellule A${number}`));
}

async function expectCells(view, expectedRows) {
  const cells = grid(view).getByRole('textbox', { name: /^Cellule [A-Z]\d+$/u });
  await expect.poll(() => cells.evaluateAll(inputs => inputs.map(input => input.value))).toEqual(expectedRows.flat());
}

test('bulk table drafts target visible source rows and persist as one guarded, undoable edit', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Noa Édition groupée'), registerByApi(reader, 'Ari Lecture groupée')]);
    const object = { id: randomUUID(), type: 'table', x: 20, y: 65, w: 500, h: 420, text: originalText };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Suivi des lignes en lot', objects: [object] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');

    const sent = [];
    const published = [];
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      const peer = route.connectToServer();
      route.onMessage(message => {
        const frame = JSON.parse(message.toString());
        if (frame.type === 'op' && frame.op?.objectId === object.id) sent.push(frame.op);
        peer.send(message);
      });
      peer.onMessage(message => {
        const frame = JSON.parse(message.toString());
        if (frame.type === 'op' && frame.op?.objectId === object.id) published.push(frame);
        route.send(message);
      });
    });
    async function snapshot() {
      const response = await reader.request.get(`/api/boards/${board.id}`);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    }
    // Une ligne de plus agrandit le tableau de sa hauteur.
    const scene = (revision, text) => ({ revision, objects: [{ ...object, text, ...(text === finalText && { h: 490 }) }] });
    const [edit, readOnly] = await Promise.all([openGrid(page, board.id, object.id), openGrid(reader, board.id, object.id)]);
    await expectCells(edit, initial);
    await expect(readOnly.getByRole('checkbox')).toHaveCount(0);
    await expect(actions(readOnly)).toHaveCount(0);
    await expect(save(readOnly)).toHaveCount(0);
    await expect(grid(readOnly).getByText('Deuxième avis', { exact: true })).toBeVisible();
    await expect(rowCheckbox(edit, 1)).toHaveCount(0);

    await rowCheckbox(edit, 3).check();
    await expect(actions(edit)).toContainText('1 ligne sélectionnée');
    await combo(edit, 'Colonne du filtre').selectOption('1');
    await filter(edit).fill('actif');
    await expectRowOrder(edit, [1, 2, 4, 5, 6]);
    await expect(rowCheckbox(edit, 3)).toHaveCount(0);
    await expect(actions(edit)).toHaveCount(0);
    await selectVisible(edit).check();
    await expect(actions(edit)).toContainText('4 lignes sélectionnées');
    await combo(edit, 'Colonne du tri').selectOption('0');
    await expectRowOrder(edit, [1, 4, 5, 6, 2]);
    await expect(selectVisible(edit)).toBeChecked();
    await rowCheckbox(edit, 5).uncheck();
    await expect(actions(edit)).toContainText('3 lignes sélectionnées');

    await combo(actions(edit), 'Colonne à modifier').selectOption('2');
    await actions(edit).getByRole('textbox', { name: 'Valeur à appliquer', exact: true }).fill(newValue);
    await button(actions(edit), 'Appliquer la valeur').click();
    for (const number of [2, 4, 6]) {
      await expect(grid(edit).getByRole('textbox', { name: `Cellule C${number}`, exact: true })).toHaveValue(newValue);
    }
    await expect(grid(edit).getByRole('textbox', { name: 'Cellule C5', exact: true })).toHaveValue('Premier avis');

    await button(actions(edit), 'Dupliquer les lignes').click();
    await expect(actions(edit)).toHaveCount(0);
    await expect(selectVisible(edit)).not.toBeChecked();
    await expect(grid(edit).getByRole('textbox', { name: 'Cellule A7', exact: true })).toHaveValue('Zèbre');
    await expect(grid(edit).getByRole('textbox', { name: 'Cellule A8', exact: true })).toHaveValue('Aube');
    await expect(grid(edit).getByRole('textbox', { name: 'Cellule A9', exact: true })).toHaveValue('Équipe');

    await rowCheckbox(edit, 4).check();
    await rowCheckbox(edit, 7).check();
    await button(actions(edit), 'Retirer les lignes').click();
    await expect(actions(edit)).toHaveCount(0);
    await filter(edit).fill('');
    await combo(edit, 'Colonne du tri').selectOption('');
    await expectCells(edit, finalRows);
    await expect(button(edit, 'Annuler le brouillon')).toBeVisible();
    expect(sent).toHaveLength(0);
    expect(published).toHaveLength(0);
    expect(await snapshot()).toEqual(scene(0, originalText));
    await expect(grid(readOnly).getByText(newValue, { exact: true })).toHaveCount(0);

    await save(edit).click();
    await expect(edit.getByRole('status').filter({ hasText: 'Cellules enregistrées.' })).toBeVisible();
    await expect.poll(snapshot).toEqual(scene(1, finalText));
    await expect(grid(readOnly).getByText(newValue, { exact: true })).toHaveCount(4);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: 'update', objectId: object.id, expectedText: originalText });
    expect(sent[0].patch).toEqual({ text: finalText, h: 490 });

    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(snapshot).toEqual(scene(2, originalText));
    await expectCells(edit, initial);
    await expect(grid(readOnly).getByText(newValue, { exact: true })).toHaveCount(0);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(snapshot).toEqual(scene(3, finalText));
    await expectCells(edit, finalRows);
    await expect(grid(readOnly).getByText(newValue, { exact: true })).toHaveCount(4);
    expect(sent.map(({ expectedText }) => expectedText)).toEqual([originalText, finalText, originalText]);
    expect(new Set(sent.map(({ id }) => id)).size).toBe(3);
    expect(published.map(({ revision, op }) => ({ revision, op }))).toEqual(sent.map(({ expectedText: _, ...op }, index) => ({ revision: index + 1, op })));

    await reader.reload();
    await showObjectProperties(reader);
    const reopened = reader.getByRole('region', { name: 'Données du tableau', exact: true });
    await expect(grid(reopened).getByText(newValue, { exact: true })).toHaveCount(4);
    await expect(reopened.getByRole('checkbox')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('retirer la dernière ligne ne touche pas à celles que le filtre cache', async ({ page }) => {
  await registerByApi(page, 'Dernière ligne');
  const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 540, h: 300, text: originalText };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Dernière ligne', objects: [object] } })).json();
  const view = await openGrid(page, board.id, object.id);
  await filter(view).fill('Salle');
  await button(view, 'Retirer la dernière ligne').click();
  await expect(button(view, 'Retirer la dernière ligne')).toBeDisabled();
  await filter(view).fill('');
  await expectCells(view, initial.filter((_, index) => index !== 1));
  await button(view, 'Retirer la dernière ligne').click();
  await expectCells(view, initial.filter((_, index) => index !== 1 && index !== 5));
});
