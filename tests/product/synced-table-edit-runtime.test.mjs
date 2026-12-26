import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { serializeTableText } from '../../server/table-text.mjs';
import { parseTableFormula } from '../../server/table-formula.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const cells = value => serializeTableText([['Mesure', 'Valeur'], ['Moyenne', value]]);
const formulaCells = (value, result, relations = false) => serializeTableText(
  [['Mesure', 'Valeur', 'Double'], ['Moyenne', value, result], ...(relations ? [['Arrivée', '2', '4']] : [])]);
const pathFor = ({ id }) => '/api/boards/' + id;

async function fixture(t, { typed = true, formula = false, relations = false } = {}) {
  const database = await temporaryDatabase();
  const sockets = new Set();
  let app = await startServer(database.path, { secureCookies: false });
  async function close() {
    await Promise.all([...sockets].map(socket => socket.close()));
    sockets.clear();
    await app.close();
  }
  t.after(async () => {
    try { await close(); } finally { await database.close(); }
  });

  const [owner, editor, colleague] = await Promise.all(['Aksel', 'Mila', 'Sara'].map(name => account(app.url, name)));
  const call = (actor, path, options = {}) => request(app.url, path, { cookie: actor.cookie, ...options, headers: {
    'X-Canevif-Account': actor.id, ...options.headers,
  } });
  const object = { id: randomUUID(), type: 'table', x: 25, y: 40, w: 480, h: 220,
    text: formula ? formulaCells('12,5', '25', relations) : cells('12,5') };
  const fields = typed ? (formula ? ['text', 'decimal', 'decimal'] : ['text', 'decimal']).map(kind => ({ id: randomUUID(), kind })) : null;
  if (formula) fields[2].formula = parseTableFormula('B * 2', fields, 2);
  const ids = [randomUUID(), randomUUID()];
  const rowLayout = relations ? { ids, edges: [[ids[0], ids[1]]] } : undefined;
  const source = await call(owner, '/api/boards/import', { method: 'POST', body: {
    name: 'Grille d’origine', objects: [object], ...(fields && { tableFields: [{ objectId: object.id, fields }] }),
    ...(rowLayout && { tableRowLayouts: [{ objectId: object.id, rowLayout }] }),
  } });
  assert.equal(source.status, 201);
  const target = await call(owner, '/api/boards', { method: 'POST', body: { name: 'Copie synchronisée' } });
  assert.equal(target.status, 201);
  const sourcePath = pathFor(source.data.board);
  const targetPath = pathFor(target.data.board);
  const share = (actor, path, role) => call(owner, path + '/share', { method: 'POST', body: { email: actor.email, role } });
  const revoke = (actor, path) => call(owner, path + '/share?email=' + encodeURIComponent(actor.email), { method: 'DELETE' });
  assert.equal((await share(editor, sourcePath, 'editor')).status, 200);
  assert.equal((await share(editor, targetPath, 'editor')).status, 200);
  assert.equal((await share(colleague, targetPath, 'editor')).status, 200);
  async function createCopy() {
    const { data } = await call(owner, targetPath);
    const id = randomUUID();
    const copied = await call(owner, targetPath + '/synced-copies', { method: 'POST', body: {
      id, sourceBoardId: source.data.board.id, sourceObjectId: object.id, draftScope: data.draftScope, x: 100, y: 50,
    } });
    assert.equal(copied.status, 201);
    return id;
  }
  const copy = await createCopy();
  const tablePath = (marker = copy) => targetPath + '/synced-copies/' + marker + '?view=table';
  const edit = (actor, body, marker, options) => call(actor, tablePath(marker), { method: 'PATCH', body, ...options });
  async function draft(actor, text, id = randomUUID()) {
    const [targetBoard, view] = await Promise.all([call(actor, targetPath), call(actor, tablePath(), { headers: { 'X-Canevif-Table-Relations': '1' } })]);
    assert.equal(targetBoard.status, 200);
    assert.equal(view.status, 200);
    return { id, draftScope: targetBoard.data.draftScope, expectedText: view.data.table.text, expectedTableFields: view.data.table.columnFields, text };
  }
  async function watch(path) {
    const socket = connectBoard(app.url, path.split('/').at(-1), owner.cookie);
    sockets.add(socket);
    await socket.open;
    const snapshot = await socket.next(message => message.type === 'snapshot');
    const operations = [];
    socket.socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      if (message.type === 'op') operations.push(message);
      if (message.type === 'ops') operations.push(...message.operations);
    });
    async function apply(input) {
      const op = { id: randomUUID(), ...input };
      socket.send({ type: 'op', draftScope: snapshot.draftScope, op });
      const reply = await socket.next(message => message.op?.id === op.id || message.opId === op.id);
      assert.equal(reply.type, 'op', reply.code);
      return reply;
    }
    return { socket, snapshot, apply, operations };
  }
  async function restart(start = startServer) {
    await close();
    app = await start(database.path, { secureCookies: false });
  }
  async function archive(path) {
    const result = await call(owner, path + '/native-archive');
    assert.equal(result.status, 200);
    return result.data;
  }
  return { database, owner, editor, colleague, source, target, sourcePath, targetPath, copy, object, fields, rowLayout, createCopy, call, share, revoke,
    tablePath, edit, draft, watch, restart, archive };
}

test('editing a linked grid commits and publishes one source operation and replays its bound receipt after restart', async t => {
  const f = await fixture(t);
  const alternate = await f.createCopy();
  const [original, target, beforeSource, beforeTarget] = await Promise.all([
    f.watch(f.sourcePath), f.watch(f.targetPath), f.archive(f.sourcePath), f.archive(f.targetPath),
  ]);
  const input = await f.draft(f.editor, cells('25,75'));
  const written = await f.edit(f.editor, input);
  assert.equal(written.status, 200, JSON.stringify(written.data));
  const revision = beforeSource.revision + 1;
  const updated = { text: input.text, columnFields: input.expectedTableFields, adjustable: true };
  assert.deepEqual(written.data, { revision, table: updated });
  const event = await original.socket.next(message => message.op?.id === input.id);
  assert.deepEqual(event, {
    type: 'op', revision, userId: f.editor.id, tableFields: input.expectedTableFields,
    op: { id: input.id, kind: 'update', objectId: f.object.id, patch: { text: input.text } },
  });
  assert.deepEqual((await f.call(f.editor, f.tablePath(alternate))).data, { table: updated });
  assert.deepEqual(await f.archive(f.targetPath), beforeTarget);
  assert.deepEqual(await f.archive(f.sourcePath), {
    revision, objects: [{ ...f.object, text: input.text }], tableFields: [{ objectId: f.object.id, fields: f.fields }],
  });
  assert.equal(target.operations.some(message => message.op?.id === input.id), false);

  const repeated = await f.edit(f.editor, input);
  assert.deepEqual(repeated.data, written.data);
  const collision = await f.edit(f.editor, { ...input, text: cells('81') });
  assert.equal(collision.status, 409);
  assert.equal(collision.data.code, 'operation_id_conflict');
  const otherMarker = await f.edit(f.editor, input, alternate);
  assert.equal(otherMarker.status, 409);
  assert.equal(otherMarker.data.code, 'operation_id_conflict');

  const captured = await f.call(f.owner, f.sourcePath + '/versions', { method: 'POST', body: { name: 'Après la copie' } });
  assert.equal(captured.status, 201);
  const preview = await f.call(f.owner, f.sourcePath + '/versions/' + captured.data.version.id);
  assert.equal(preview.status, 200);
  assert.equal(preview.data.version.revision, revision);
  assert.deepEqual(preview.data.objects, [{ ...f.object, text: input.text }]);
  assert.deepEqual(preview.data.tableFields, [{ objectId: f.object.id, fields: f.fields }]);

  const reader = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const journal = reader.prepare('SELECT board_id, user_id, revision, payload FROM board_operations WHERE operation_id = ?').all(input.id);
    assert.equal(journal.length, 1);
    assert.equal(journal[0].board_id, f.source.data.board.id);
    assert.equal(journal[0].user_id, f.editor.id);
    assert.equal(journal[0].revision, revision);
    const logged = JSON.parse(journal[0].payload);
    assert.equal(logged.patch.text, input.text);
    assert.match(logged.expectedTextHash, /^[a-f0-9]{64}$/u);
    assert.equal(Object.hasOwn(logged, 'expectedText'), false);
  } finally { reader.close(); }
  assert.equal(original.operations.filter(message => message.op?.id === input.id).length, 1);

  await f.restart();
  assert.deepEqual((await f.edit(f.editor, input)).data, written.data);
  assert.deepEqual(await f.archive(f.targetPath), beforeTarget);
  assert.equal((await f.archive(f.sourcePath)).revision, revision);
});

test('linked grid writes require current dual grants and locks and compare text and fields atomically', async t => {
  const f = await fixture(t);
  const [source, target] = await Promise.all([f.watch(f.sourcePath), f.watch(f.targetPath)]);
  const baseline = await f.archive(f.sourcePath);
  const initial = await f.draft(f.editor, cells('37,5'));
  const forbidden = async (result, status, code) => {
    const response = await result;
    assert.equal(response.status, status, JSON.stringify(response.data));
    assert.equal(response.data.code, code);
    assert.equal(Object.hasOwn(response.data, 'table'), false);
  };

  const colleagueScope = (await f.call(f.colleague, f.targetPath)).data.draftScope;
  await forbidden(f.edit(f.colleague, { ...initial, draftScope: colleagueScope }), 404, 'synced_copy_source_unavailable');
  await forbidden(f.edit(f.editor, initial, undefined, { headers: { 'X-Canevif-Account': f.owner.id } }), 403, 'synced_copy_account_changed');
  await forbidden(f.edit(f.editor, { ...initial, draftScope: randomUUID() }), 403, 'write_scope_changed');
  await forbidden(f.edit(f.editor, { ...initial, expectedTableFields: null }), 400, 'invalid_request');
  await forbidden(f.edit(f.editor, { ...initial, text: serializeTableText([['Mesure', 'Valeur']]) }), 400, 'invalid_request');
  await forbidden(f.edit(f.editor, { ...initial, text: cells('non numérique') }), 400, 'invalid_request');
  assert.equal((await f.share(f.editor, f.sourcePath, 'viewer')).status, 200);
  await forbidden(f.edit(f.editor, initial), 403, 'forbidden');
  assert.equal((await f.share(f.editor, f.sourcePath, 'editor')).status, 200);
  assert.equal((await f.share(f.editor, f.targetPath, 'viewer')).status, 200);
  await forbidden(f.edit(f.editor, initial), 403, 'forbidden');
  assert.equal((await f.share(f.editor, f.targetPath, 'editor')).status, 200);
  await forbidden(f.edit(f.editor, initial), 403, 'write_scope_changed');
  assert.deepEqual(await f.archive(f.sourcePath), baseline);
  assert.equal(source.operations.some(message => message.op?.id === initial.id), false);
  assert.equal(target.operations.some(message => message.op?.id === initial.id), false);

  const editable = await f.draft(f.editor, cells('37,5'));
  await target.apply({ kind: 'update', objectId: f.copy, patch: { locked: true } });
  assert.equal((await f.call(f.editor, f.tablePath())).data.table.adjustable, false);
  await forbidden(f.edit(f.editor, editable), 409, 'object_locked');
  await target.apply({ kind: 'update', objectId: f.copy, patch: { locked: false } });
  await source.apply({ kind: 'update', objectId: f.object.id, patch: { locked: true } });
  assert.equal((await f.call(f.editor, f.tablePath())).data.table.adjustable, false);
  await forbidden(f.edit(f.editor, editable), 409, 'object_locked');
  await source.apply({ kind: 'update', objectId: f.object.id, patch: { locked: false } });

  const changedFields = [f.fields[0], { ...f.fields[1], kind: 'text' }];
  const fieldsUpdate = await source.apply({ kind: 'update', objectId: f.object.id, expectedText: editable.expectedText,
    expectedTableFields: editable.expectedTableFields, patch: { text: editable.expectedText, tableFields: changedFields } });
  await forbidden(f.edit(f.editor, editable), 409, 'table_fields_changed');
  assert.equal((await f.archive(f.sourcePath)).revision, fieldsUpdate.revision);

  assert.equal((await f.share(f.colleague, f.sourcePath, 'editor')).status, 200);
  const [first, second] = await Promise.all([f.draft(f.editor, cells('25')), f.draft(f.colleague, cells('30'))]);
  const [one, two] = await Promise.all([f.edit(f.editor, first), f.edit(f.colleague, second)]);
  assert.deepEqual([one.status, two.status].sort(), [200, 409]);
  const winner = one.status === 200 ? { actor: f.editor, input: first, reply: one } : { actor: f.colleague, input: second, reply: two };
  const rejected = one.status === 409 ? { input: first, reply: one } : { input: second, reply: two };
  assert.equal(rejected.reply.data.code, 'text_changed');
  assert.equal(winner.reply.data.revision, fieldsUpdate.revision + 1);
  assert.equal(winner.reply.data.table.text, winner.input.text);
  await source.socket.next(message => message.op?.id === winner.input.id);
  assert.equal(source.operations.some(message => [initial.id, editable.id, rejected.input.id].includes(message.op?.id)), false);
  assert.equal(target.operations.some(message => [first.id, second.id].includes(message.op?.id)), false);

  await target.apply({ kind: 'update', objectId: f.copy, patch: { locked: true } });
  await forbidden(f.edit(winner.actor, winner.input), 409, 'object_locked');
  await target.apply({ kind: 'update', objectId: f.copy, patch: { locked: false } });
  assert.equal((await f.revoke(winner.actor, f.sourcePath)).status, 200);
  await forbidden(f.edit(winner.actor, winner.input), 404, 'synced_copy_source_unavailable');
  assert.equal((await f.archive(f.sourcePath)).revision, winner.reply.data.revision);

  await source.apply({ kind: 'delete', objectId: f.object.id });
  await source.apply({ kind: 'create', object: f.object });
  await forbidden(f.edit(f.owner, { ...winner.input, draftScope: target.snapshot.draftScope }), 404, 'synced_copy_source_unavailable');
});

test('linked plain tables keep null field layouts while permitting cell edits', async t => {
  const f = await fixture(t, { typed: false });
  const input = await f.draft(f.editor, cells('Texte'));
  assert.equal(input.expectedTableFields.fields, null);
  const response = await f.edit(f.editor, input);
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.deepEqual(response.data.table, { text: input.text, columnFields: input.expectedTableFields, adjustable: true });
  assert.equal(Object.hasOwn(await f.archive(f.sourcePath), 'tableFields'), false);
});

test('linked grid edits preserve dependencies and formulas under both current grants', async t => {
  const f = await fixture(t, { formula: true, relations: true });
  const reader = await f.watch(f.sourcePath);
  const old = await f.call(f.editor, f.tablePath());
  assert.equal(old.status, 200);
  assert.equal(old.data.table.adjustable, false);
  assert.equal(Object.hasOwn(old.data.table.columnFields, 'rowLayout'), false);

  const updateText = formulaCells('8', '16', true);
  const draft = await f.draft(f.editor, updateText);
  assert.deepEqual(draft.expectedTableFields.rowLayout, f.rowLayout);
  const { rowLayout, ...oldFields } = draft.expectedTableFields;
  const stale = await f.edit(f.editor, { ...draft, expectedTableFields: oldFields });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'table_fields_changed');
  const written = await f.edit(f.editor, draft);
  assert.equal(written.status, 200);
  assert.deepEqual(written.data.table.columnFields, draft.expectedTableFields);
  assert.deepEqual(await reader.socket.next(message => message.op?.id === draft.id), {
    type: 'op', revision: written.data.revision, userId: f.editor.id, tableFields: oldFields, tableRowLayout: rowLayout,
    op: { id: draft.id, kind: 'update', objectId: f.object.id, patch: { text: updateText } },
  });
  assert.deepEqual((await f.archive(f.sourcePath)).tableRowLayouts, [{ objectId: f.object.id, rowLayout }]);
  assert.equal(Object.hasOwn(await f.archive(f.targetPath), 'tableRowLayouts'), false);

  const projection = await f.call(f.colleague, f.tablePath(), { headers: { 'X-Canevif-Table-Relations': '1' } });
  assert.equal(projection.status, 404);
  assert.deepEqual(Object.keys(projection.data).sort(), ['code', 'message']);
  await f.restart();
  assert.deepEqual((await f.edit(f.editor, draft)).data, written.data);
});

test('linked formulas reject altered calculations, publish one recalculation and survive restart', async t => {
  const f = await fixture(t, { formula: true });
  const original = await f.watch(f.sourcePath);
  const initial = await f.archive(f.sourcePath);
  const input = await f.draft(f.editor, formulaCells('7,5', '15'));
  const forged = await f.edit(f.editor, { ...input, text: formulaCells('7,5', '16') });
  assert.equal(forged.status, 400);
  assert.equal(forged.data.code, 'invalid_request');
  assert.match(forged.data.message, /cellules calculées/u);
  assert.deepEqual(await f.archive(f.sourcePath), initial);

  const update = await f.edit(f.editor, input);
  assert.equal(update.status, 200);
  assert.equal(update.data.revision, initial.revision + 1);
  assert.deepEqual(update.data.table, { text: input.text, columnFields: input.expectedTableFields, adjustable: true });
  const event = await original.socket.next(message => message.op?.id === input.id);
  assert.equal(event.op.patch.text, input.text);
  assert.deepEqual(event.tableFields, input.expectedTableFields);
  assert.equal(original.operations.filter(message => message.op?.id === input.id).length, 1);

  const exported = await f.archive(f.sourcePath);
  assert.equal(exported.objects[0].text, input.text);
  assert.deepEqual(exported.tableFormulas, [{ objectId: f.object.id,
    formulaFields: [{ id: f.fields[2].id, formula: f.fields[2].formula }] }]);
  assert.equal(Object.hasOwn(exported.tableFields[0].fields[2], 'formula'), false);

  const reimported = await f.call(f.owner, '/api/boards/import', { method: 'POST', body: { name: 'Formules restaurées', ...exported } });
  assert.equal(reimported.status, 201);
  const importedFields = await f.call(f.owner, pathFor(reimported.data.board) + '/table-fields/' + f.object.id);
  assert.deepEqual(importedFields.data.fields, f.fields);

  await f.restart();
  assert.deepEqual((await f.edit(f.editor, input)).data, update.data);
  assert.deepEqual(await f.archive(f.sourcePath), exported);
  assert.equal((await f.revoke(f.editor, f.sourcePath)).status, 200);
  const revoked = await f.edit(f.editor, input);
  assert.ok([403, 404].includes(revoked.status));
  assert.deepEqual(await f.archive(f.sourcePath), exported);
});

const presentationHeaders = { 'X-Canevif-Table-Presentation': '1', 'X-Canevif-Table-Relations': '1' };
const readLayout = (f, actor = f.owner, marker = f.copy) => f.call(actor, f.tablePath(marker), { headers: presentationHeaders });
const saveLayout = (f, actor, body, marker = f.copy, headers) =>
  f.call(actor, f.tablePath(marker).replace('?view=table', '?view=table-presentation'), { method: 'PUT', body, headers });

async function layoutInput(f) {
  const { data } = await readLayout(f);
  const { copyGeneration, sourceGeneration, tag } = data.table.savedPresentation;
  const { data: board } = await f.call(f.owner, f.targetPath);
  return { copyGeneration, sourceGeneration, draftScope: board.draftScope, expectedTag: tag,
    presentation: { mode: 'kanban', title: f.fields[0].id, group: f.fields[0].id } };
}

test('only the destination owner can remember the strict layout of one live linked grid', async t => {
  const f = await fixture(t);
  const alternate = await f.createCopy();
  const input = await layoutInput(f);
  const [beforeSource, beforeTarget] = await Promise.all([f.archive(f.sourcePath), f.archive(f.targetPath)]);
  assert.equal(input.expectedTag, null);
  assert.equal((await saveLayout(f, f.owner, input, f.copy, { 'X-Canevif-Account': f.editor.id })).status, 403);
  const { data: editorBoard } = await f.call(f.editor, f.targetPath);
  assert.equal((await saveLayout(f, f.editor, { ...input, draftScope: editorBoard.draftScope })).status, 403);
  assert.equal((await saveLayout(f, f.owner, input, alternate)).data.code, 'synced_table_presentation_changed');
  assert.equal((await saveLayout(f, f.owner, { ...input, sourceGeneration: input.sourceGeneration + 1 })).data.code,
    'synced_table_presentation_changed');
  assert.equal((await saveLayout(f, f.owner, { ...input, presentation: { ...input.presentation, query: 'Privé' } })).status, 400);
  assert.equal((await saveLayout(f, f.owner, { ...input, presentation: { ...input.presentation, group: f.fields[1].id } })).data.code,
    'synced_table_presentation_columns');

  const written = await saveLayout(f, f.owner, input);
  assert.equal(written.status, 200);
  const saved = written.data.savedPresentation;
  assert.deepEqual(saved.presentation, input.presentation);
  assert.ok(saved.tag && saved.writable);
  assert.deepEqual((await readLayout(f)).data.table.savedPresentation, saved);
  assert.deepEqual((await readLayout(f, f.editor)).data.table.savedPresentation, { ...saved, writable: false });
  assert.equal((await readLayout(f, f.owner, alternate)).data.table.savedPresentation.presentation, null);
  assert.equal((await f.call(f.owner, f.tablePath())).data.table.savedPresentation, undefined);
  assert.deepEqual(await f.archive(f.sourcePath), beforeSource);
  assert.deepEqual(await f.archive(f.targetPath), beforeTarget);
  assert.equal((await saveLayout(f, f.owner, input)).data.code, 'synced_table_presentation_changed');

  await f.share(f.editor, f.sourcePath, 'viewer');
  const reader = await readLayout(f, f.editor);
  assert.equal(reader.status, 200);
  assert.equal(reader.data.table.adjustable, false);
  assert.equal(reader.data.table.savedPresentation, undefined);
  await f.revoke(f.editor, f.sourcePath);
  assert.equal((await readLayout(f, f.editor)).status, 404);
  await f.share(f.editor, f.sourcePath, 'editor');
  await f.revoke(f.editor, f.targetPath);
  assert.equal((await readLayout(f, f.editor)).status, 404);

  const cleared = await saveLayout(f, f.owner, { ...input, expectedTag: saved.tag, presentation: null });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.data.savedPresentation.presentation, null);
  assert.notEqual(cleared.data.savedPresentation.tag, saved.tag);
});

const linkedLayoutLegacy = process.env.CANEVIF_T247_T246_SUPPORT;
test('linked layout survives a real T246 cell write and stays bound to its generation after rollback', {
  skip: linkedLayoutLegacy ? false : 'Set CANEVIF_T247_T246_SUPPORT to the verified T246 support.mjs.',
}, async t => {
  const f = await fixture(t);
  const input = await layoutInput(f);
  const newResult = await saveLayout(f, f.owner, input);
  assert.equal(newResult.status, 200);
  const saved = newResult.data.savedPresentation;
  const { startServer: startLegacy } = await import(pathToFileURL(resolve(linkedLayoutLegacy)).href);
  await f.restart(startLegacy);
  const old = await readLayout(f);
  assert.equal(old.status, 200);
  assert.equal(old.data.table.savedPresentation, undefined);
  assert.equal((await saveLayout(f, f.owner, { ...input, presentation: null })).status, 404);
  const cellDraft = await f.draft(f.owner, cells('25,75'));
  const savedCell = await f.edit(f.owner, cellDraft);
  assert.equal(savedCell.status, 200);
  await f.restart();
  const read = await readLayout(f);
  assert.equal(read.status, 200);
  assert.equal(read.data.table.text, cells('25,75'));
  assert.deepEqual(read.data.table.savedPresentation, saved);

  await f.restart(startLegacy);
  const original = await f.watch(f.sourcePath);
  const beforeRestoration = (await f.archive(f.sourcePath)).objects.find(object => object.id === f.object.id);
  await original.apply({ kind: 'delete', objectId: f.object.id });
  const restored = await original.apply({ kind: 'create', object: beforeRestoration });
  assert.ok(restored.revision > saved.sourceGeneration);
  await f.restart();

  const former = await readLayout(f);
  assert.equal(former.status, 404);
  assert.equal(former.data.code, 'synced_copy_source_unavailable');
  assert.equal((await saveLayout(f, f.owner, { ...input, expectedTag: saved.tag })).status, 404);
  const replacement = await f.createCopy();
  const fresh = await readLayout(f, f.owner, replacement);
  assert.equal(fresh.status, 200);
  assert.equal(fresh.data.table.text, cells('25,75'));
  assert.deepEqual(fresh.data.table.columnFields.fields, f.fields);
  assert.equal(fresh.data.table.savedPresentation.sourceGeneration, restored.revision);
  assert.equal(fresh.data.table.savedPresentation.tag, null);
  assert.equal(fresh.data.table.savedPresentation.presentation, null);
  const crossed = await saveLayout(f, f.owner, { ...input, expectedTag: saved.tag }, replacement);
  assert.equal(crossed.status, 409);
  assert.equal(crossed.data.code, 'synced_table_presentation_changed');
});
