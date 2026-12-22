import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const initial = [
  ['Projet', 'Montant', 'Échéance'],
  ['Équipe Alpha', '1,25', '2024-02-29'],
  ['Équipe Bêta', '2.50', '2026-11-30'],
  ['Équipe Gamma', '', ''],
];
const originalText = serializeTableText(initial);
const moveOrder = [0, 2, 1];
const movedRows = initial.map(row => moveOrder.map(index => row[index]));
const movedText = serializeTableText(movedRows);
const structureLabel = 'Modifier les colonnes du tableau';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true });
const grid = view => view.getByRole('table', { name: 'Cellules du tableau', exact: true });
const headings = view => grid(view).getByRole('columnheader');
const cell = (view, address) => grid(view).getByRole('textbox', { name: `Cellule ${address}`, exact: true });
const structuralColumn = view => combo(view, 'Colonne à modifier dans le tableau');
const type = (view, letter) => combo(view, `Type de la colonne ${letter}`);
const save = view => button(view, 'Enregistrer les cellules');

async function openGrid(page, boardId, objectId) {
  await page.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(grid(view)).toBeVisible();
  return view;
}

async function expectTypes(view, lettersAndKinds) {
  await expect(headings(view)).toHaveText(lettersAndKinds.map(([letter, kind]) =>
    new RegExp(`^${letter}\\s*${kind}$`, 'u')));
}

function observeSocket(page, boardPath, { sent, received }) {
  // Firefox's passive frame events can expose UTF-8 bytes as Latin-1 characters.
  return page.routeWebSocket(url => url.pathname === boardPath + '/live', route => {
    const peer = route.connectToServer();
    route.onMessage(message => {
      if (sent) sent(JSON.parse(message.toString('utf8')));
      peer.send(message);
    });
    peer.onMessage(message => {
      if (received) received(JSON.parse(message.toString('utf8')));
      route.send(message);
    });
  });
}

test('typed table fields update on their own, are validated locally, and keep identities when shared columns move', async ({ page, browser, baseURL }) => {
  test.setTimeout(125_000);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Lou Types de grille'), registerByApi(reader, 'Ari Lecteur de grille')]);
    const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 540, h: 300, text: originalText };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Données et types de recette', objects: [object] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const boardPath = `/api/boards/${board.id}`;
    const sent = [];
    const delivered = [];
    await Promise.all([
      observeSocket(page, boardPath, { sent: frame => {
        if (frame.type?.startsWith('op')) sent.push(frame);
      } }),
      observeSocket(reader, boardPath, { received: frame => {
        if (frame.type === 'op') delivered.push(frame);
        else if (frame.type === 'ops') delivered.push(...frame.operations);
      } }),
    ]);
    async function readFields() {
      const result = await reader.request.get(boardPath + '/table-fields/' + object.id);
      expect(result.status()).toBe(200);
      return await result.json();
    }
    async function snapshot() {
      const result = await reader.request.get(boardPath);
      expect(result.status()).toBe(200);
      const { revision, objects } = await result.json();
      return { revision, objects };
    }
    const scene = (revision, text) => ({ revision, objects: [{ ...object, text }] });
    async function expectCommit(number, beforeText, afterText, beforeFields, afterFields) {
      await expect.poll(snapshot).toEqual(scene(number, afterText));
      await expect.poll(readFields).toEqual({ generation, fields: afterFields });
      await expect.poll(() => sent.length).toBe(number);
      const { op } = sent[number - 1];
      expect(sent[number - 1].type).toBe('op');
      expect(op).toMatchObject({ kind: 'update', objectId: object.id, expectedText: beforeText,
        expectedTableFields: { generation, fields: beforeFields }, patch: { text: afterText, tableFields: afterFields } });
      expect(Object.keys(op.patch).sort()).toEqual(['tableFields', 'text']);
      await expect.poll(() => delivered.map(event => event.revision)).toEqual(Array.from({ length: number }, (_, index) => index + 1));
      expect(delivered[number - 1]).toMatchObject({ revision: number,
        op: { id: op.id, kind: 'update', objectId: object.id, patch: { text: afterText } },
        tableFields: { generation, fields: afterFields } });
      expect(delivered[number - 1].op.patch).toEqual({ text: afterText });
      expect(delivered[number - 1].op).not.toHaveProperty('expectedText');
      expect(delivered[number - 1].op).not.toHaveProperty('expectedTableFields');
    }
    const [edit, viewOnly] = await Promise.all([openGrid(page, board.id, object.id), openGrid(reader, board.id, object.id)]);
    const { generation, fields: initialFields } = await readFields();
    expect(Number.isSafeInteger(generation)).toBe(true);
    expect(generation).toBeLessThan(0);
    expect(initialFields).toBeNull();
    await expect(headings(viewOnly)).toHaveText(['A', 'B', 'C']);
    await expect(viewOnly.getByText(structureLabel, { exact: true })).toHaveCount(0);
    await expect(save(viewOnly)).toHaveCount(0);

    await edit.getByText(structureLabel, { exact: true }).click();
    await structuralColumn(edit).selectOption('1');
    await expect(edit.getByRole('textbox', { name: 'Nom de la colonne B', exact: true })).toHaveValue('Montant');
    await expect(type(edit, 'B')).toHaveValue('text');
    await type(edit, 'B').selectOption('decimal');
    await structuralColumn(edit).selectOption('2');
    await type(edit, 'C').selectOption('date');
    await expectTypes(edit, [['A', 'Texte'], ['B', 'Décimal'], ['C', 'Date']]);
    await expect(headings(viewOnly)).toHaveText(['A', 'B', 'C']);
    expect(await snapshot()).toEqual(scene(0, originalText));
    expect(sent).toHaveLength(0);

    await save(edit).click();
    await expectTypes(viewOnly, [['A', 'Texte'], ['B', 'Décimal'], ['C', 'Date']]);
    await expect.poll(() => sent.length).toBe(1);
    const typed = sent[0].op.patch.tableFields;
    expect(typed.map(({ kind }) => kind)).toEqual(['text', 'decimal', 'date']);
    const ids = typed.map(({ id }) => id);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
    await expectCommit(1, originalText, originalText, null, typed);

    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(headings(viewOnly)).toHaveText(['A', 'B', 'C']);
    await expectCommit(2, originalText, originalText, typed, null);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expectTypes(viewOnly, [['A', 'Texte'], ['B', 'Décimal'], ['C', 'Date']]);
    await expectCommit(3, originalText, originalText, null, typed);

    for (const [address, invalid, alert] of [
      ['B2', 'vingt', 'La cellule B2 doit contenir un nombre décimal.'],
      ['C3', '2023-02-29', 'La cellule C3 doit contenir une date au format AAAA-MM-JJ.'],
    ]) {
      await cell(edit, address).fill(invalid);
      await save(edit).click();
      await expect(edit.getByRole('alert').filter({ hasText: alert })).toBeVisible();
      await expect(cell(edit, address)).toHaveValue(invalid);
      expect(await snapshot()).toEqual(scene(3, originalText));
      expect(sent).toHaveLength(3);
      await button(edit, 'Annuler le brouillon').click();
    }
    await expect(cell(edit, 'B2')).toHaveValue('1,25');
    await expect(cell(edit, 'C3')).toHaveValue('2026-11-30');

    const filterColumn = combo(edit, 'Colonne du filtre');
    await filterColumn.selectOption('1');
    await edit.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true }).fill('1,25');
    await expect(cell(edit, 'A3')).toHaveCount(0);
    await structuralColumn(edit).selectOption('2');
    await expect(type(edit, 'C')).toHaveValue('date');
    await button(edit, 'Déplacer avant').click();
    await expect(filterColumn).toHaveValue('2');
    await expect(cell(edit, 'A2')).toHaveValue('Équipe Alpha');
    await expect(cell(edit, 'A3')).toHaveCount(0);
    await expect(cell(edit, 'B2')).toHaveValue('2024-02-29');
    await expect(cell(edit, 'C2')).toHaveValue('1,25');
    await expectTypes(edit, [['A', 'Texte'], ['B', 'Date'], ['C', 'Décimal']]);
    await expectTypes(viewOnly, [['A', 'Texte'], ['B', 'Décimal'], ['C', 'Date']]);
    expect(sent).toHaveLength(3);
    expect(await snapshot()).toEqual(scene(3, originalText));

    await save(edit).click();
    await expectTypes(viewOnly, [['A', 'Texte'], ['B', 'Date'], ['C', 'Décimal']]);
    const movedFields = moveOrder.map(index => typed[index]);
    await expectCommit(4, originalText, movedText, typed, movedFields);
    const alpha = grid(viewOnly).getByRole('row').filter({ has: reader.getByRole('cell', { name: 'Équipe Alpha', exact: true }) });
    await expect(alpha.getByRole('cell')).toHaveText(movedRows[1]);
  } finally {
    await context.close();
  }
});
