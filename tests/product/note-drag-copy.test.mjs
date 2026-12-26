import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { noteDragBatchType } from '../../server/note-drag.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

test('drag copies preserve authorized notes and reject changed sources and mismatched translations atomically', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: false });
  const [owner, reader] = await Promise.all(['Lou', 'Jo'].map(name => account(app.url, name)));
  const note = fields => ({ id: randomUUID(), type: 'sticky', text: 'Étudier le parcours', x: 30, y: 25, w: 160, h: 160, ...fields });
  const sources = [note({ fill: '#e3bdf4', shape: 'ellipse', stickySketch: [[[5, 25], [981, 943]]] }), note({ x: 260 })];
  const call = (path, method = 'GET', body) => request(app.url, path, {
    cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id },
  });
  let live;
  let watching;
  t.after(async () => {
    try { await Promise.all([live?.close(), watching?.close()]); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const imported = await call('/api/boards/import', 'POST', { name: 'Copies de recette', objects: sources });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const board = `/api/boards/${boardId}`;
  assert.equal((await call(board + '/share', 'POST', { email: reader.email, role: 'viewer' })).status, 200);
  const connect = user => connectBoard(app.url, boardId, user.cookie, [['account', user.id], ['richText', '1'], ['richTextLists', '1'],
    ['richTextLinks', '1'], ['richCopy', '1']]);
  live = connect(owner);
  watching = connect(reader);
  await Promise.all([live.open, watching.open]);
  const first = await live.next(frame => frame.type === 'snapshot');
  const readerState = await watching.next(frame => frame.type === 'snapshot');
  assert.equal(first.noteDragCopies, true);
  const { draftScope, revision } = first;
  const label = { version: 1, label: { basis: sources[0].text, runs: [{ start: 0, end: 7, bold: true, link: 'https://links.example.test/parcours' }] } };
  const style = { id: randomUUID(), kind: 'update', objectId: sources[0].id, expectedText: sources[0].text, observedRevision: revision,
    patch: {}, expectedTextFormat: null, textFormat: label };
  live.send({ type: 'op-rich-text', draftScope, op: style });
  const styled = await live.next(frame => frame.op?.id === style.id || frame.opId === style.id);
  assert.equal(styled.type, 'op', styled.code);
  const format = styled.textFormat;

  function batch(observedRevision, delta = { x: 120, y: -30 }) {
    const operations = sources.map(source => ({ id: randomUUID(), kind: 'create',
      object: { ...source, id: randomUUID(), x: source.x + delta.x, y: source.y + delta.y, locked: false } }));
    return { type: noteDragBatchType, id: operations[0].id, draftScope, operations,
      noteDrag: { observedRevision, sources: sources.map(source => source.id) },
      textFormats: [{ objectId: operations[0].object.id, format }] };
  }
  const accepted = batch(styled.revision);
  live.send(accepted);
  for (const [index, op] of accepted.operations.entries()) {
    const commit = await live.next(frame => frame.op?.id === op.id || frame.type === 'batch-error' && frame.id === accepted.id);
    assert.equal(commit.type, 'op', commit.code);
    assert.deepEqual(commit.op, op);
    assert.deepEqual(commit.textFormat, index === 0 ? format : undefined);
    const readerCopy = await watching.next(frame => frame.op?.id === op.id);
    assert.deepEqual(readerCopy, commit);
  }
  const scene = (await call(board)).data;
  assert.deepEqual(scene.objects.slice(0, 2), sources);
  assert.deepEqual(scene.objects.slice(2), accepted.operations.map(({ object }) => object));

  async function reject(input, code) {
    live.send(input);
    const error = await live.next(frame => frame.type === 'batch-error' && frame.id === input.id);
    assert.equal(error.code, code);
  }
  const malformed = batch(scene.revision);
  malformed.operations[1].object.x += 8;
  await reject(malformed, 'note_drag_changed');
  const withoutFormat = batch(scene.revision);
  withoutFormat.textFormats = [];
  await reject(withoutFormat, 'note_drag_changed');
  const stale = batch(scene.revision);
  for (const locked of [true, false]) {
    const op = { id: randomUUID(), kind: 'update', objectId: sources[0].id, patch: { locked } };
    live.send({ type: 'op', draftScope, op });
    const changed = await live.next(frame => frame.op?.id === op.id || frame.opId === op.id);
    assert.equal(changed.type, 'op', changed.code);
  }
  await reject(stale, 'note_drag_changed');
  assert.equal((await call(board)).data.revision, scene.revision + 2);

  live.send(accepted);
  for (const { id } of accepted.operations) await live.next(frame => frame.type === 'ack' && frame.opId === id);
  assert.equal((await call(board)).data.revision, scene.revision + 2);
  const readOnly = batch(scene.revision + 2);
  watching.send({ ...readOnly, draftScope: readerState.draftScope ?? draftScope });
  const denial = await watching.next(frame => frame.type === 'batch-error' && frame.id === readOnly.id);
  assert.equal(denial.code, 'write_scope_changed');
});

test('mixed drag copies negotiate shapes separately and respect workshop creation restrictions', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: false });
  const clients = [];
  t.after(async () => {
    try { await Promise.all(clients.map(client => client.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor] = await Promise.all(['Lou', 'Jo'].map(name => account(app.url, name)));
  const objects = [
    { id: randomUUID(), type: 'sticky', text: 'Note', x: -300, y: 25, w: 125, h: 140 },
    { id: randomUUID(), type: 'rect', text: 'Rectifier', x: 30, y: 25, w: 160, h: 120, shape: 'rounded-rectangle' },
    { id: randomUUID(), type: 'text', text: 'Préciser', x: 240, y: 25, w: 160, h: 120 },
  ];
  const call = (path, method = 'GET', body) => request(app.url, path, {
    cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id },
  });
  const imported = await call('/api/boards/import', 'POST', { name: 'Copies mixtes de recette', objects });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const board = `/api/boards/${boardId}`;
  assert.equal((await call(board + '/share', 'POST', { email: editor.email, role: 'editor' })).status, 200);
  async function connect(actor, mixed) {
    const connection = connectBoard(app.url, boardId, actor.cookie, [['account', actor.id], ['richText', '1'],
      ['richTextLists', '1'], ['richTextLinks', '1'], ['richTextShapeLabels', '1'], ['richCopy', '1'],
      ...(mixed ? [['objectDragCopies', '1']] : [])]);
    clients.push(connection);
    await connection.open;
    return { connection, snapshot: await connection.next(frame => frame.type === 'snapshot') };
  }
  const [host, writer, legacy] = await Promise.all([connect(owner, true), connect(editor, true), connect(editor, false)]);
  assert.equal(writer.snapshot.objectDragCopies, true);
  assert.equal(legacy.snapshot.noteDragCopies, true);
  assert.equal(legacy.snapshot.objectDragCopies, undefined);
  const shape = objects[1];
  const format = { version: 1, label: { basis: shape.text, runs: [{ start: 0, end: shape.text.length, italic: true }] } };
  const style = { id: randomUUID(), kind: 'update', objectId: shape.id, observedRevision: host.snapshot.revision, expectedText: shape.text,
    patch: {}, expectedTextFormat: null, textFormat: format };
  host.connection.send({ type: 'op-rich-text', draftScope: host.snapshot.draftScope, op: style });
  const styled = await host.connection.next(frame => frame.op?.id === style.id || frame.opId === style.id);
  assert.equal(styled.type, 'op', styled.code);

  function batch(actor) {
    const operations = objects.map(source => ({ id: randomUUID(), kind: 'create',
      object: { ...source, id: randomUUID(), x: source.x + 185, y: source.y + 215, locked: false } }));
    return { type: noteDragBatchType, id: operations[0].id, draftScope: actor.snapshot.draftScope, operations,
      noteDrag: { observedRevision: styled.revision, sources: objects.map(source => source.id) },
      textFormats: [{ objectId: operations[1].object.id, format }] };
  }
  async function reject(actor, input, code) {
    actor.connection.send(input);
    const error = await actor.connection.next(frame => frame.type === 'batch-error' && frame.id === input.id);
    assert.equal(error.code, code);
  }
  await reject(legacy, batch(legacy), 'invalid_request');
  const workshopPath = `${board}/workshop/tools?shapeTools=1`;
  const policy = { active: true, images: true, drawing: true, shapes: false, draftScope: host.snapshot.draftScope };
  assert.equal((await call(workshopPath, 'PATCH', { ...policy, expectedVersion: 0 })).status, 200);
  await reject(writer, batch(writer), 'workshop_tool_restricted');
  assert.equal((await call(board)).data.revision, styled.revision);
  assert.equal((await call(workshopPath, 'PATCH', { ...policy, shapes: true, expectedVersion: 1 })).status, 200);

  const accepted = batch(writer);
  writer.connection.send(accepted);
  for (const [index, op] of accepted.operations.entries()) {
    const committed = await writer.connection.next(frame => frame.op?.id === op.id || frame.type === 'batch-error' && frame.id === accepted.id);
    assert.equal(committed.type, 'op', committed.code);
    assert.deepEqual(committed.op, op);
    assert.deepEqual(committed.textFormat, index === 1 ? format : undefined);
  }
  assert.deepEqual((await call(board)).data.objects, [...objects, ...accepted.operations.map(({ object }) => object)]);
});
