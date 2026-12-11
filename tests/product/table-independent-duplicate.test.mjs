import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { deletedObjectRecoveryWindowMs } from '../../server/deleted-objects.mjs';
import { createStore } from '../../server/store.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { operationInput } from '../../server/validation.mjs';
import { temporaryDatabase } from './support.mjs';

const text = serializeTableText([['Projet', 'Coût', 'Total'], ['Alpha', '2', '4'], ['Beta', '3', '6']]);
const fields = ['text', 'decimal', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
fields[2].formula = [{ fieldId: fields[1].id }, '*', { constant: '2' }];
const rowIds = [randomUUID(), randomUUID()];
const rowLayout = { ids: rowIds, edges: [rowIds] };
const format = (basis, color) => ({ version: 1, label: { basis, list: [{ start: 0, depth: 1, kind: 'ordered' }],
  runs: [{ start: 0, end: basis.length, color, link: 'https://links.example.test/grille' }] } });
const alpha = format('Alpha', '#432190');

async function fixture(t, now = Date.now) {
  const database = await temporaryDatabase();
  let store = createStore(database.path, {}, {}, { now });
  t.after(async () => { try { store.close(); } finally { await database.close(); } });
  function member(name) {
    const user = store.createUser(name, `${randomUUID()}@example.test`, 'fixture-inutilisable');
    const sessionHash = randomUUID();
    const time = Date.now();
    store.replaceSession(null, sessionHash, user.id, time, time + 60_000);
    return { user, principal: { kind: 'member', accountId: user.id, accountPins: [user.id], sessionHash } };
  }
  const owner = member('Lou propriétaire');
  const editor = member('Célia éditrice');
  const viewer = member('Jo lecteur');
  const board = store.createBoard(owner.user.id, 'Grilles indépendantes');
  store.grant(board.id, owner.user.id, editor.user.email, 'editor');
  store.grant(board.id, owner.user.id, viewer.user.email, 'viewer');
  const scope = store.snapshot(board.id, owner.user.id).draftScope;
  const source = { id: randomUUID(), type: 'table', x: -40, y: 30, w: 400, h: 220, text };
  const apply = operation => store.applyOperation(board.id, owner.user.id, operationInput({ id: randomUUID(), ...operation }), scope);
  const readFields = objectId => store.readTableFields(board.id, owner.user.id, objectId, owner.principal);
  const snapshot = () => store.snapshot(board.id, owner.user.id);
  const archive = () => store.nativeArchiveScene(board.id, owner.user.id, owner.principal, 3, { links: true, cellFormats: true });
  const archiveWithoutCellFormats = () => store.nativeArchiveScene(board.id, owner.user.id, owner.principal, 3, { links: true });
  const generation = apply({ kind: 'create', object: source }).revision;
  const initialized = apply({ kind: 'update', objectId: source.id, expectedText: text, expectedTableFields: readFields(source.id),
    patch: { text, tableFields: fields, tableRowLayout: rowLayout } });
  function edit(objectId, observedRevision, expectedTextFormat, textFormat, after = 'Alpha') {
    return store.applyRichCell(board.id, owner.user.id, { id: randomUUID(), objectId, observedRevision,
      expectedTableFields: readFields(objectId), rowId: rowIds[0], columnId: fields[0].id,
      expectedText: 'Alpha', expectedTextFormat, text: after, textFormat }, scope, owner.principal.sessionHash, owner.principal,
    { cellLists: true, cellLinks: true });
  }
  const formatted = edit(source.id, initialized.revision, null, alpha);
  const command = () => ({ id: randomUUID(), action: 'copy', draftScope: scope, sourceId: source.id,
    sourceGeneration: generation, observedRevision: snapshot().revision, objectId: randomUUID() });
  const history = (action, previousId) => ({ id: randomUUID(), action, draftScope: scope, previousId });
  const change = (input, actor = owner) => store.changeIndependentTableCopy(board.id, actor.user.id, input, actor.principal);
  const comment = objectId => store.createComment(board.id, editor.user.id,
    { objectId, parentId: null, text: 'Commentaire concurrent' }, editor.principal);
  const setBounds = bounds => store.boardCanvasBounds.update(board.id, owner.user.id, { bounds, expectedVersion: 0, draftScope: scope }, owner.principal);
  return { database, owner, viewer, source, formatted, apply, edit, comment, command, history, change, snapshot, readFields, archive, archiveWithoutCellFormats, setBounds,
    prune() { store.pruneDeletedObjects(); },
    restart(factory = createStore) { store.close(); store = factory(database.path, {}, {}, { now }); } };
}

const predecessor = process.env.MONAPP_TABLE_COPY_PREVIOUS_STORE;
test('a received grid copy and its exact restoration survive a real previous store', { skip: !predecessor }, async t => {
  const f = await fixture(t);
  const { createStore: previous } = await import(pathToFileURL(resolve(predecessor)).href);
  const copy = f.command();
  const result = f.change(copy);
  const copiedObject = { ...f.source, id: copy.objectId, x: -12, y: 58, locked: false };
  assert.deepEqual(result.receipt, { id: copy.id, action: 'copy', objectId: copy.objectId, generation: 4, revision: 4 });
  assert.deepEqual(result.commit.op.object, copiedObject);
  assert.deepEqual(result.commit.tableFields, { generation: 4, fields, rowLayout });
  assert.deepEqual(result.tableTextFormat, f.formatted.tableTextFormat);
  assert.deepEqual(f.change(copy), { receipt: result.receipt });
  assert.throws(() => f.change({ ...copy, objectId: randomUUID() }), { code: 'table_copy_changed' });
  assert.equal(f.snapshot().revision, 4);

  f.restart(previous);
  assert.deepEqual(f.snapshot().objects, [f.source, copiedObject]);
  assert.deepEqual(f.readFields(copy.objectId), { generation: 4, fields, rowLayout });
  assert.deepEqual(f.archive().tableTextFormats.find(({ objectId }) => objectId === copy.objectId)?.format, result.tableTextFormat);
  assert.throws(() => f.apply({ kind: 'delete', objectId: copy.objectId }), { code: 'rich_cell_edit_required' });
  f.edit(f.source.id, 4, alpha, null, 'Après');

  f.restart();
  const undo = f.history('undo', copy.id);
  assert.deepEqual(f.change(undo).receipt, { id: undo.id, action: 'undo', objectId: copy.objectId, generation: 4, revision: 6 });
  assert.equal(f.snapshot().objects.length, 1);
  assert.equal(f.archiveWithoutCellFormats().objects.length, 1);
  f.restart(previous);
  assert.equal(f.archive().tableTextFormats.some(({ objectId }) => objectId === copy.objectId), false);
  assert.throws(() => f.readFields(copy.objectId), { code: 'table_not_found' });

  f.restart();
  const redo = f.history('redo', undo.id);
  const restored = f.change(redo);
  assert.deepEqual(restored.receipt, { id: redo.id, action: 'redo', objectId: copy.objectId, generation: 7, revision: 7 });
  assert.deepEqual(restored.commit.op.object, copiedObject);
  assert.deepEqual(f.readFields(copy.objectId), { generation: 7, fields, rowLayout });
  assert.deepEqual(f.change(redo), { receipt: restored.receipt });
  assert.throws(() => f.change(f.history('redo', undo.id)), { code: 'table_copy_changed' });
  assert.deepEqual(f.archive().tableTextFormats.find(({ objectId }) => objectId === copy.objectId)?.format, result.tableTextFormat);
  assert.notEqual(f.snapshot().objects[0].text, copiedObject.text);
  assert.equal(f.snapshot().revision, 7);
});

test('grid copy rejects obsolete observations and history never removes edited or referenced cells', async t => {
  const f = await fixture(t);
  const stale = f.command();
  const recolored = format('Alpha', '#112233');
  const changed = f.edit(f.source.id, stale.observedRevision, alpha, recolored);
  assert.equal(changed.op.patch.text, undefined);
  assert.throws(() => f.change(stale), { code: 'table_copy_changed' });
  assert.throws(() => f.change(f.command(), f.viewer), { code: 'forbidden' });
  assert.throws(() => f.change(f.command(), { ...f.owner, principal: { ...f.owner.principal, accountPins: [] } }), { code: 'table_copy_account_changed' });
  assert.throws(() => f.change({ ...f.command(), draftScope: randomUUID() }), { code: 'write_scope_changed' });
  f.apply({ kind: 'update', objectId: f.source.id, patch: { locked: true } });
  const locked = f.snapshot();
  assert.throws(() => f.change(f.command()), { code: 'table_copy_changed' });
  assert.deepEqual(f.snapshot(), locked);
  f.apply({ kind: 'update', objectId: f.source.id, patch: { locked: false } });
  const valid = f.command();
  assert.equal(f.snapshot().objects.length, 1);
  f.change(valid);
  const unaltered = f.snapshot().revision;
  const out = f.edit(valid.objectId, unaltered, recolored, alpha);
  f.edit(valid.objectId, out.revision, alpha, recolored);
  assert.throws(() => f.change(f.history('undo', valid.id)), { code: 'table_copy_changed' });

  const referenced = f.command();
  f.change(referenced);
  f.comment(referenced.objectId);
  const afterComment = f.snapshot();
  assert.throws(() => f.change(f.history('undo', referenced.id)), { code: 'table_copy_changed' });
  assert.deepEqual(f.snapshot(), afterComment);
  f.setBounds({ width: 320, height: 320 });
  const bounded = f.snapshot();
  assert.throws(() => f.change(f.command()), { code: 'table_copy_changed' });
  assert.deepEqual(f.snapshot(), bounded);
});

test('a failed rich-cell write rolls back the copy, the typed fields and the command receipt', async t => {
  const f = await fixture(t);
  const sql = new DatabaseSync(f.database.path);
  const copy = f.command();
  const original = f.archive();
  try {
    sql.exec(`CREATE TRIGGER fail_copy_cell BEFORE INSERT ON board_rich_table_cells
      BEGIN SELECT RAISE(ABORT, 'echec_synthetique_cellule'); END`);
    assert.throws(() => f.change(copy), { message: 'echec_synthetique_cellule' });
    assert.deepEqual(f.archive(), original);
    assert.throws(() => f.readFields(copy.objectId), { code: 'table_not_found' });
    sql.exec('DROP TRIGGER fail_copy_cell');
    const confirmed = f.change(copy);
    assert.equal(confirmed.receipt.revision, original.revision + 1);
    assert.deepEqual(f.change(copy), { receipt: confirmed.receipt });
  } finally { sql.close(); }
});

test('an expired undo releases the copied sidecars and retains the replay receipt', async t => {
  let now = Date.now();
  const f = await fixture(t, () => now);
  const copy = f.command();
  f.change(copy);
  const undo = f.history('undo', copy.id);
  const { receipt } = f.change(undo);
  const revision = f.snapshot().revision;
  now += deletedObjectRecoveryWindowMs;
  assert.throws(() => f.change(f.history('redo', undo.id)), { code: 'table_copy_expired' });
  f.prune();
  const sql = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    for (const table of ['board_table_fields', 'board_rich_table_cells', 'board_table_copy_recovery']) {
      assert.equal(sql.prepare(`SELECT 1 FROM ${table} WHERE object_id = ?`).get(copy.objectId), undefined);
    }
  } finally { sql.close(); }
  assert.equal(f.snapshot().revision, revision);
  assert.deepEqual(f.change(undo), { receipt });
});
