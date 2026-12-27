import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { openBoardSearch, registerByApi, showObjectProperties } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const tablePanel = page => page.getByRole('region', { name: 'Données du tableau', exact: true });
const tableCells = panel => panel.getByRole('table', { name: 'Cellules du tableau', exact: true });
const liveStatus = page => page.locator('#connection-status');

/** L’écriture seule : une page rouverte dit en plus ce que son auteur voyait. */
const written = ({ seen, ...message }) => message;
async function pickFromOutline(page, name) {
  await openBoardSearch(page);
  await page.locator('.outline-list').getByRole('button', { name, exact: typeof name === 'string' }).click();
}

async function renameNote(page, note, text) {
  await pickFromOutline(page, note.text + ' Post-it');
  await showObjectProperties(page);
  const input = page.getByRole('textbox', { name: 'Texte', exact: true });
  await expect(input).toHaveValue(note.text);
  await input.fill(text);
  await input.press('Tab');
}

async function storedDrafts(page, { userId, boardId, scope, markers, previousLevel = 'base' }) {
  return page.evaluate(async ({ userId, boardId, scope, markers, previousLevel }) => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('canevif-drafts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction('operations', 'readonly');
        const store = transaction.objectStore('operations');
        const all = store.getAll();
        // Read precisely the same compound index and scope as the previous client.
        const scopes = [scope];
        if (previousLevel !== 'base') scopes.push('\u0000canevif-table-fields:' + scope);
        if (previousLevel === 'formula') scopes.push('\u0000canevif-table-formulas:' + scope);
        const legacy = scopes.map(lane => store.index('board').getAll(IDBKeyRange.only([userId, boardId, lane])));
        transaction.onabort = () => reject(transaction.error);
        transaction.oncomplete = () => resolve({
          version: database.version,
          records: all.result.filter(record => record.userId === userId && record.boardId === boardId).map(record => ({
            id: record.id,
            scope: record.scope,
            sequence: record.sequence,
            encrypted: record.ciphertext instanceof ArrayBuffer && record.ciphertext.byteLength > 16
              && record.iv instanceof Uint8Array && record.iv.length === 12,
            cleartext: markers.some(marker => JSON.stringify(record).includes(marker)),
          })),
          legacyIds: legacy.flatMap(request => request.result.map(record => record.id)),
        });
      });
    } finally {
      database.close();
    }
  }, { userId, boardId, scope, markers, previousLevel });
}

async function routeOperations(page, boardPath, { sent, events, acks, withholdReceipt = false, holdObjectId, omitTableFields = false, omitFormulas = false, omitRelations = false }) {
  await page.routeWebSocket(url => url.pathname === boardPath + '/live', route => {
    const peer = route.connectToServer();
    route.onMessage(message => {
      const data = JSON.parse(message.toString('utf8'));
      if (data.type === 'op') {
        sent.push(data);
        if (data.op.objectId === holdObjectId) return;
      }
      peer.send(message);
    });
    peer.onMessage(message => {
      const data = JSON.parse(message.toString('utf8'));
      if (data.type === 'op') events.push(data);
      if (data.type === 'ops') events.push(...data.operations);
      if (data.type === 'ack') acks.push(data);
      if ((omitTableFields || omitFormulas || omitRelations) && data.type === 'snapshot') {
        if (omitTableFields) delete data.tableFieldEdits;
        if (omitFormulas) delete data.tableRowFormulas;
        if (omitRelations) delete data.tableRowRelations;
        route.send(JSON.stringify(data));
        return;
      }
      if (!withholdReceipt || !['op', 'ops', 'ack'].includes(data.type)) route.send(message);
    });
  });
}

test('replays encrypted typed and ordinary drafts in order after losing the typed confirmation', ({ page, context }) => verifyReplay({ page, context }, 'typed'));
test('replays encrypted formula drafts and their suffix after losing a confirmation', ({ page, context }) => verifyReplay({ page, context }, 'formula'));
test('replays encrypted relation drafts and their suffix after losing a confirmation', ({ page, context }) => verifyReplay({ page, context }, 'relations'));

async function verifyReplay({ page, context }, mode) {
  test.setTimeout(125_000);
  const formula = mode === 'formula';
  const relations = mode === 'relations';
  const extraRows = relations ? [['Livraison', '2,5']] : [];
  await registerByApi(page, 'Noa Brouillons typés');
  const me = await context.request.get('/api/auth/me');
  expect(me.status()).toBe(200);
  const { user } = await me.json();

  const before = { id: randomUUID(), type: 'sticky', x: 610, y: 60, w: 160, h: 114, text: 'Note initiale' };
  const after = { id: randomUUID(), type: 'sticky', x: 610, y: 210, w: 160, h: 114, text: 'Note suivante' };
  const originalText = serializeTableText([['Projet', 'Montant'], ['Exemple', '1,25'], ...extraRows]);
  const table = { id: randomUUID(), type: 'table', x: 40, y: 55, w: 500, h: 310, text: originalText };
  const markers = ['Avant-' + randomUUID(), 'Grille-' + randomUUID(), 'Après-' + randomUUID()];
  const updatedText = serializeTableText([['Projet', 'Montant'], [markers[1], formula ? '1.25' : '1,25'], ...extraRows]);

  const created = await context.request.post('/api/boards/import', { data: {
    name: 'Reprise de brouillons de grille',
    objects: [before, table, after],
  } });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  const boardPath = '/api/boards/' + board.id;
  const entry = '/?board=' + board.id;
  const tableEntry = entry + '#object=' + table.id;
  async function readFields() {
    const result = await context.request.get(boardPath + '/table-fields/' + table.id, { headers: { 'X-Canevif-Table-Relations': '1' } });
    expect(result.status()).toBe(200);
    return result.json();
  }
  async function snapshot() {
    const result = await context.request.get(boardPath);
    expect(result.status()).toBe(200);
    const { revision, objects } = await result.json();
    return { revision, textById: Object.fromEntries(objects.map(({ id, text }) => [id, text])) };
  }

  const first = { sent: [], events: [], acks: [] };
  await routeOperations(page, boardPath, { ...first, withholdReceipt: true, holdObjectId: after.id });
  await page.goto(entry);
  await expect(liveStatus(page)).toContainText('En direct');
  const baseline = await snapshot();
  const initialFields = await readFields();
  expect(initialFields.fields).toBeNull();

  await renameNote(page, before, markers[0]);
  await expect.poll(() => first.sent.length).toBe(1);
  const earlier = first.sent[0];
  expect(earlier.op).toMatchObject({ objectId: before.id, patch: { text: markers[0] } });
  expect(earlier.op).not.toHaveProperty('expectedTableFields');
  const scope = earlier.draftScope;
  expect(typeof scope).toBe('string');
  expect(scope.length).toBeGreaterThan(0);
  const protocol = relations ? 'relations' : formula ? 'formulas' : 'fields';
  const protectedScope = '\u0000canevif-table-' + protocol + ':' + scope;
  const draftKey = { userId: user.id, boardId: board.id, scope, markers, previousLevel: relations ? 'formula' : formula ? 'typed' : 'base' };
  const drafts = () => storedDrafts(page, draftKey);
  await expect.poll(async () => (await drafts()).legacyIds).toEqual([earlier.op.id]);

  await pickFromOutline(page, /^Tableau(?:\s+Tableau)?$/u);
  await showObjectProperties(page);
  const grid = tablePanel(page);
  await expect(tableCells(grid)).toBeVisible();
  if (relations) {
    await grid.getByText('Dépendances entre les lignes', { exact: true }).click();
    await grid.getByRole('combobox', { name: 'Autre ligne', exact: true }).selectOption({ label: 'Ligne 2 · Livraison' });
    await button(grid, 'Ajouter la dépendance').click();
  } else {
    await grid.getByText('Modifier les colonnes du tableau', { exact: true }).click();
    await grid.getByRole('combobox', { name: 'Colonne à modifier dans le tableau', exact: true }).selectOption('1');
    const kind = grid.getByRole('combobox', { name: 'Type de la colonne B', exact: true });
    await expect(kind).toHaveValue('text');
    if (formula) {
      await grid.getByRole('textbox', { name: 'Formule par ligne', exact: true }).fill('2.5 / 2');
      await button(grid, 'Appliquer au brouillon').click();
    } else await kind.selectOption('decimal');
  }
  await tableCells(grid).getByRole('textbox', { name: 'Cellule A2', exact: true }).fill(markers[1]);
  await button(grid, 'Enregistrer les cellules').click();
  await expect.poll(() => first.sent.length).toBe(2);
  const typed = first.sent[1];
  expect(typed.draftScope).toBe(scope);
  expect(typed.op).toMatchObject({ objectId: table.id, expectedText: originalText, expectedTableFields: initialFields,
    patch: { text: updatedText, tableFields: [{ kind: 'text' }, { kind: relations ? 'text' : 'decimal' }] } });
  const layout = typed.op.patch.tableRowLayout;
  if (relations) expect(layout).toMatchObject({ ids: [expect.any(String), expect.any(String)], edges: [[layout.ids[1], layout.ids[0]]] });
  const fields = { generation: initialFields.generation, fields: typed.op.patch.tableFields, ...(layout && { rowLayout: layout }) };
  await expect.poll(readFields).toEqual(fields);
  await expect.poll(() => first.events.map(({ op, revision }) => [op.id, revision])).toEqual([
    [earlier.op.id, baseline.revision + 1],
    [typed.op.id, baseline.revision + 2],
  ]);
  await expect(liveStatus(page)).toContainText('Synchronisation');

  await renameNote(page, after, markers[2]);
  await expect.poll(async () => (await drafts()).records.length).toBe(3);
  const pending = await drafts();
  expect(pending.version).toBe(1);
  const [legacy, barrier, suffix] = pending.records;
  expect(pending.records.map(({ scope }) => scope)).toEqual([scope, protectedScope, protectedScope]);
  expect(legacy.id).toBe(earlier.op.id);
  expect(barrier.id).toBe(typed.op.id);
  expect(new Set(pending.records.map(({ id }) => id)).size).toBe(3);
  expect(pending.legacyIds).toEqual([legacy.id]);
  expect(pending.records.every(({ sequence, encrypted, cleartext }) =>
    Number.isSafeInteger(sequence) && encrypted && !cleartext)).toBe(true);
  expect(legacy.sequence).toBeLessThan(barrier.sequence);
  expect(barrier.sequence).toBeLessThan(suffix.sequence);

  const committed = await snapshot();
  expect(committed).toEqual({
    revision: baseline.revision + 2,
    textById: { ...baseline.textById, [before.id]: markers[0], [table.id]: updatedText },
  });

  await page.close();
  const withoutCapability = await context.newPage();
  const guarded = { sent: [], events: [], acks: [] };
  await routeOperations(withoutCapability, boardPath, { ...guarded, omitTableFields: mode === 'typed', omitFormulas: formula, omitRelations: relations });
  await withoutCapability.goto(tableEntry);
  await expect(withoutCapability.getByText(
    'Les modifications de grille en attente reprendront avec une version du serveur compatible.', { exact: true },
  )).toBeVisible();
  await expect.poll(() => guarded.acks.map(({ opId, revision }) => [opId, revision])).toEqual([
    [earlier.op.id, baseline.revision + 1],
  ]);
  await expect.poll(() => storedDrafts(withoutCapability, draftKey)).toEqual({
    version: 1, records: [barrier, suffix], legacyIds: [],
  });
  expect(guarded.sent.map(written)).toEqual([written(earlier)]);
  expect(guarded.sent[0].seen).toMatchObject({ own: true });
  expect(guarded.events).toEqual([]);
  expect(await snapshot()).toEqual(committed);
  expect(await readFields()).toEqual(fields);
  await withoutCapability.close();

  const reopened = await context.newPage();
  const replay = { sent: [], events: [], acks: [] };
  await routeOperations(reopened, boardPath, replay);
  await reopened.goto(tableEntry);
  await showObjectProperties(reopened);
  const recoveredGrid = tablePanel(reopened);
  if (relations) {
    await recoveredGrid.getByText('Dépendances entre les lignes', { exact: true }).click();
    await expect(recoveredGrid.getByRole('definition').filter({ hasText: 'Ligne 2 · Livraison' })).toBeVisible();
  } else await expect(tableCells(recoveredGrid).getByRole('columnheader', { name: formula ? /^B\s*Formule$/u : /^B\s*Décimal$/u })).toBeVisible();
  await expect(tableCells(recoveredGrid).getByRole('textbox', { name: 'Cellule A2', exact: true })).toHaveValue(markers[1]);
  await expect.poll(() => replay.sent.map(({ op }) => op.id)).toEqual([barrier.id, suffix.id]);
  expect(written(replay.sent[0])).toEqual(written(typed));
  expect(replay.sent[1]).toMatchObject({ draftScope: scope, op: { objectId: after.id, patch: { text: markers[2] } } });
  expect(replay.sent[1].op).not.toHaveProperty('expectedTableFields');
  const previouslySentSuffix = first.sent.find(({ op }) => op.id === suffix.id);
  if (previouslySentSuffix) expect(written(replay.sent[1])).toEqual(written(previouslySentSuffix));

  await expect.poll(() => [...guarded.acks, ...replay.acks].map(({ opId, revision }) => [opId, revision])).toEqual([
    [earlier.op.id, baseline.revision + 1],
    [typed.op.id, baseline.revision + 2],
  ]);
  await expect.poll(() => replay.events.map(({ op, revision }) => [op.id, revision])).toEqual([
    [suffix.id, baseline.revision + 3],
  ]);
  await expect(liveStatus(reopened)).toContainText('En direct');
  await expect.poll(() => storedDrafts(reopened, draftKey)).toEqual({ version: 1, records: [], legacyIds: [] });
  expect(await snapshot()).toEqual({ revision: committed.revision + 1, textById: { ...committed.textById, [after.id]: markers[2] } });
  expect(await readFields()).toEqual(fields);
}
