import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createBoardVersionCaptureExecutor } from '../../server/board-version-capture.mjs';
import { createStore } from '../../server/store.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { operationInput } from '../../server/validation.mjs';
import { temporaryDatabase } from './support.mjs';

const head = ['Projet', 'Tâche'];
const design = ['Équipe Alpha', 'Design'];
const dev = ['Équipe Alpha', 'Dev'];
const release = ['Équipe Alpha', 'Déploiement'];
const template = { id: 'grille', type: 'table', x: 10, y: 20, w: 400, h: 220 };
const text = serializeTableText([head, design, dev, release]);
const fields = head.map(() => ({ id: randomUUID(), kind: 'text' }));
const [designId, devId, releaseId, insertedId] = Array.from({ length: 4 }, randomUUID);
const rowLayout = { ids: [designId, devId, releaseId], edges: [[designId, devId], [devId, releaseId]] };

async function fixture(t, startingRuntime = createStore) {
  const fixtureDb = await temporaryDatabase();
  let active = startingRuntime(fixtureDb.path);
  t.after(async () => { try { active.close(); } finally { await fixtureDb.close(); } });
  const session = randomUUID();
  const time = Date.now();
  const owner = active.createUser('Propriétaire de la grille', randomUUID() + '@example.test', 'fixture-inutilisable');
  const outsider = active.createUser('Autre espace de travail', randomUUID() + '@example.test', 'fixture-inutilisable');
  active.replaceSession(null, session, owner.id, time, time + 60_000);
  const board = active.createBoard(owner.id, 'Dépendances de lignes');
  const anchor = active.versions.prepareNamedCapture(board.id, owner.id, session).anchor;
  const apply = operation => active.applyOperation(board.id, owner.id, operation, anchor.draftScope);
  const object = { ...template, text };
  const { revision: generation } = apply({ id: randomUUID(), kind: 'create', object });
  return { path: fixtureDb.path, session, owner, outsider, board, anchor, apply, object, generation,
    get store() { return active; },
    select(boardId = board.id, reader = owner) { return active.readTableFields(boardId, reader.id, object.id); },
    restart(factory = createStore) { active.close(); active = factory(fixtureDb.path); } };
}

function update(expected, expectedText, after, rows) {
  return operationInput({
    id: randomUUID(), kind: 'update', objectId: template.id, expectedTableFields: expected, expectedText,
    patch: { text: after, tableFields: fields, ...(rows !== undefined && { tableRowLayout: rows }) },
  });
}

test('IDs follow rows through reorder, insertion, deletion and recovery with a guarded commit', async t => {
  const f = await fixture(t);
  const initial = f.select();
  assert.deepEqual(initial, { fields: null, generation: f.generation });
  const firstOp = update(initial, text, text, rowLayout);
  const initialized = f.apply(firstOp);
  const baseline = { generation: f.generation, fields, rowLayout: firstOp.patch.tableRowLayout };
  assert.deepEqual(initialized.tableFields, baseline);
  assert.deepEqual(f.apply(firstOp), { duplicate: true, revision: initialized.revision });
  assert.throws(() => f.select(f.board.id, f.outsider), { code: 'board_not_found' });

  const other = f.store.createBoard(f.outsider.id, 'Grille homonyme');
  const otherScope = f.store.snapshot(other.id, f.outsider.id).draftScope;
  const { revision: otherGeneration } = f.store.applyOperation(other.id, f.outsider.id,
    { id: randomUUID(), kind: 'create', object: f.object }, otherScope);
  assert.deepEqual(f.select(other.id, f.outsider), { generation: otherGeneration, fields: null });
  assert.throws(() => f.select(other.id), { code: 'board_not_found' });

  const inserted = serializeTableText([head, release, ['Équipe Alpha', 'Recette'], design, dev]);
  const moved = { ...baseline.rowLayout, ids: [releaseId, insertedId, designId, devId] };
  assert.deepEqual(f.apply(update(baseline, text, inserted, moved)).tableFields.rowLayout, moved);
  assert.throws(() => f.apply(update(initial, inserted, inserted, moved)), { code: 'table_fields_changed' });
  assert.throws(() => f.apply({ ...update(baseline, inserted, inserted, moved), id: firstOp.id }), { code: 'operation_id_conflict' });

  const shortened = serializeTableText([head, release, ['Équipe Alpha', 'Recette'], design]);
  const withoutDev = { ids: [releaseId, insertedId, designId], edges: [] };
  const deleted = f.apply(update(f.select(), inserted, shortened, withoutDev)).tableFields;
  assert.deepEqual(deleted.rowLayout, withoutDev);
  const restored = f.apply(update(deleted, shortened, inserted, moved)).tableFields;
  assert.deepEqual(restored.rowLayout, moved);

  f.apply({ id: randomUUID(), kind: 'delete', objectId: f.object.id });
  assert.throws(() => f.select(), { code: 'table_not_found' });
  const recreated = f.apply({ id: randomUUID(), kind: 'create', object: { ...f.object, text: inserted } });
  assert.deepEqual(recreated.tableFields, { ...restored, generation: recreated.revision });
  f.restart();
  assert.deepEqual(f.select(), recreated.tableFields);
});

test('capture worker, restore, imports and duplicate preserve the graph of the captured revision', async t => {
  const f = await fixture(t);
  const active = f.apply(update(f.select(), text, text, rowLayout)).tableFields;
  const { byteBudget } = f.store.versions.prepareNamedCapture(f.board.id, f.owner.id, f.session);
  const executor = createBoardVersionCaptureExecutor(f.path);
  let snapshot;
  try { snapshot = await executor.capture(f.board.id, f.anchor, { byteBudget }); }
  finally { await executor.close(); }
  assert.deepEqual(JSON.parse(snapshot.tableFields), [{ objectId: template.id, fields, rowLayout: active.rowLayout }]);
  const version = f.store.versions.saveNamedCapture(f.board.id, f.owner.id, f.session, 'Graphe épinglé', f.anchor, snapshot);
  const copy = f.store.duplicateBoard(f.board.id, f.owner.id);
  const archived = f.store.nativeArchiveScene(f.board.id, f.owner.id);
  assert.deepEqual(archived.tableRowLayouts, [{ objectId: template.id, rowLayout: active.rowLayout }]);
  assert.equal(Object.hasOwn(archived.objects[0], 'rowLayout'), false);
  const archiveFields = [{ objectId: template.id, fields, rowLayout: active.rowLayout }];
  const imported = f.store.importBoard(f.owner.id, 'Copie JSON', archived.objects, { tableFields: archiveFields });
  f.apply(update(active, text, text, { ...active.rowLayout, edges: [] }));
  const restore = f.store.versions.restore(f.board.id, f.owner.id, version.id);
  for (const result of [copy, imported, restore]) {
    assert.deepEqual(f.select(result.id), { generation: -1, fields, rowLayout: active.rowLayout });
  }
  assert.deepEqual(f.store.versions.preview(f.board.id, f.owner.id, version.id).tableFields, archiveFields);
});

const previousRuntime = process.env.CANEVIF_T213_T212_SERVER;
test('exact T212 rollback keeps cells readable and prevents a changed graph from silently reattaching', {
  skip: previousRuntime ? false : 'Set CANEVIF_T213_T212_SERVER to the verified T212 store.mjs.',
}, async t => {
  const { createStore: createLegacyStore } = await import(pathToFileURL(resolve(previousRuntime)).href);
  const f = await fixture(t, createLegacyStore);
  const old = f.apply(update(f.select(), text, text, undefined)).tableFields;
  const oldVersion = f.store.versions.save(f.board.id, f.owner.id, 'Version T212');
  assert.deepEqual(f.select(), old);

  f.restart();
  assert.deepEqual(f.select(), old);
  const next = f.apply(update(old, text, text, rowLayout)).tableFields;
  const nextVersion = f.store.versions.save(f.board.id, f.owner.id, 'Version T213');
  f.restart(createLegacyStore);
  assert.deepEqual(f.select(), old);
  assert.deepEqual(f.store.versions.preview(f.board.id, f.owner.id, nextVersion.id).tableFields,
    [{ objectId: template.id, fields }]);
  const oldCopy = f.store.versions.restore(f.board.id, f.owner.id, nextVersion.id);
  assert.deepEqual(f.select(oldCopy.id), { generation: -1, fields });
  f.restart();
  assert.deepEqual(f.select(), next);
  assert.deepEqual(f.select(oldCopy.id), { generation: -1, fields });

  // Even an accepted same-text write through the exact old code invalidates current row positions.
  f.restart(createLegacyStore);
  f.apply(update(old, text, text, undefined));
  f.restart();
  assert.deepEqual(f.select(), old);
  const retained = new DatabaseSync(f.path, { readOnly: true });
  try {
    const row = retained.prepare('SELECT active, layout FROM board_table_row_layouts WHERE board_id = ? AND object_id = ?')
      .get(f.board.id, template.id);
    assert.equal(row.active, 0);
    assert.deepEqual(JSON.parse(row.layout), next.rowLayout);
  } finally { retained.close(); }

  const oldRestored = f.store.versions.restore(f.board.id, f.owner.id, oldVersion.id);
  const nextRestored = f.store.versions.restore(f.board.id, f.owner.id, nextVersion.id);
  assert.deepEqual(f.select(oldRestored.id), { generation: -1, fields });
  assert.deepEqual(f.select(nextRestored.id), { generation: -1, fields, rowLayout: next.rowLayout });
});
