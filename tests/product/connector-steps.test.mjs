import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { connectorStepAnchor } from '../../server/connector-step-layout.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const path = id => '/api/boards/' + id;
const newShape = (x, text) => ({ id: randomUUID(), type: 'rect', shape: 'rectangle', x, y: 0, w: 96, h: 68, text });
function scene() {
  const from = newShape(0, 'Départ');
  const to = newShape(240, 'Arrivée');
  const connector = { id: randomUUID(), type: 'connector', x: 48, y: 34, w: 240, h: 0,
    fromId: from.id, toId: to.id, lineAnchors: 'outline', lineStartArrow: 'arrow', lineEndArrow: 'arrow',
    linePattern: 'dotted', points: [{ x: 0, y: 0 }, { x: 240, y: 0 }] };
  return [from, to, connector];
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  let server = await startServer(database.path, { secureCookies: false, staticDir: null });
  async function stop() {
    await Promise.all(sockets.splice(0).map(socket => socket.close()));
    await server.close();
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, reader, editor] = await Promise.all(['Lou', 'Yaël', 'Nora'].map(name => account(server.url, name)));
  const call = (user, route, method = 'GET', body, pin = user.id) => request(server.url, route,
    { method, body, cookie: user.cookie, headers: pin === null ? {} : { 'X-Canevif-Account': pin } });
  async function open(id, user = owner) {
    const socket = connectBoard(server.url, id, user.cookie, [['account', user.id]]);
    sockets.push(socket);
    await socket.open;
    const snapshot = await socket.next(event => event.type === 'snapshot');
    return { socket, snapshot, async write(input) {
      const op = { id: randomUUID(), ...input };
      socket.send({ type: 'op', op, draftScope: snapshot.draftScope });
      const confirmed = await socket.next(event => event.opId === op.id || event.op?.id === op.id);
      assert.equal(confirmed.type, 'op', confirmed.code);
    } };
  }
  async function install(objects, actor = owner) {
    const imported = await call(actor, '/api/boards/import', 'POST', { name: 'Diagramme de recette', objects });
    assert.equal(imported.status, 201, imported.data?.code);
    return imported.data.board.id;
  }
  const board = async (id, actor = owner) => {
    const response = await call(actor, path(id));
    assert.equal(response.status, 200);
    return { revision: response.data.revision, objects: response.data.objects };
  };
  return { owner, reader, editor, open, call, board, install, database,
    restart: async () => { await stop(); server = await startServer(database.path, { secureCookies: false, staticDir: null }); },
    share: async (id, user, role) => {
      assert.equal((await call(owner, path(id) + '/share', 'POST', { email: user.email, role })).status, 200);
    },
    command: (id, user, input, pin) => call(user, path(id) + '/connector-steps', 'POST', input, pin) };
}
const insert = (snapshot, from, to, connector) => ({ action: 'insert', requestId: randomUUID(),
  draftScope: snapshot.draftScope, observedRevision: snapshot.revision, connectorId: connector.id,
  anchor: connectorStepAnchor(connector, from, to) });
const inverse = (action, previousRequestId, draftScope) => ({ action, requestId: randomUUID(), previousRequestId, draftScope });

test('insert, undo and redo commit contiguous native operations to both accounts and replay after restart', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const [from, to, connector] = scene();
  const id = await f.install([from, to, connector]);
  await f.share(id, f.reader, 'viewer');
  const reader = await f.open(id, f.reader);
  const owner = await f.open(id);
  const initial = await f.board(id);
  const input = insert(owner.snapshot, from, to, connector);
  const rawFrames = [];
  reader.socket.socket.on('message', raw => rawFrames.push(JSON.parse(raw.toString())));
  const inserted = await f.command(id, f.owner, input);
  assert.equal(inserted.status, 201, inserted.data?.code);
  const receipt = inserted.data.receipt;
  await reader.socket.next(message => message.revision === receipt.lastRevision && message.op?.objectId === connector.id);
  const publication = rawFrames.find(frame => frame.type === 'ops' && frame.operations.at(-1).revision === receipt.lastRevision);
  assert.deepEqual(publication.operations.map(entry => entry.op.kind), ['create', 'create', 'update']);
  const changed = await f.board(id, f.reader);
  assert.equal(changed.revision, initial.revision + 3);
  assert.deepEqual(changed.objects.find(object => object.id === from.id), initial.objects[0]);
  assert.deepEqual(changed.objects.find(object => object.id === to.id), initial.objects[1]);
  assert.deepEqual(changed.objects.find(object => object.id === receipt.stepId),
    { id: receipt.stepId, type: 'rect', shape: 'rectangle', x: 136, y: 12, w: 64, h: 44,
      text: 'Étape', fill: '#ffffff', stroke: '#33404b', strokeWidth: 2, textAlign: 'center' });
  assert.equal(changed.objects.find(object => object.id === connector.id).fromId, receipt.stepId);
  assert.equal(changed.objects.find(object => object.id === connector.id).lineEndArrow, 'arrow');

  await f.restart();
  assert.deepEqual((await f.command(id, f.owner, input)).data.receipt, receipt);
  assert.deepEqual(await f.board(id), changed);
  assert.equal((await f.command(id, f.owner, { ...input, observedRevision: receipt.lastRevision })).status, 409);

  const undone = await f.command(id, f.owner, inverse('undo', receipt.requestId, input.draftScope));
  assert.equal(undone.status, 200, undone.data?.code);
  assert.deepEqual(await f.board(id), { revision: initial.revision + 6, objects: initial.objects });
  const redone = await f.command(id, f.owner, inverse('redo', undone.data.receipt.requestId, input.draftScope));
  assert.equal(redone.status, 200, redone.data?.code);
  assert.notEqual(redone.data.receipt.stepId, receipt.stepId);
  assert.equal(redone.data.receipt.connectorId, connector.id);
  assert.equal((await f.board(id)).revision, initial.revision + 9);
  assert.equal((await f.command(id, f.owner, inverse('undo', receipt.requestId, input.draftScope))).status, 409);
});

test('stale geometry, account pin, editor rights, and a cross-board live copy leave all objects intact', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const [from, to, connector] = scene();
  const id = await f.install([from, to, connector]);
  await f.share(id, f.reader, 'viewer');
  await f.share(id, f.editor, 'editor');
  const owner = await f.open(id);
  const peer = await f.open(id, f.editor);
  const reader = await f.open(id, f.reader);
  const untouched = await f.board(id);
  const input = insert(owner.snapshot, from, to, connector);
  assert.equal((await f.command(id, f.owner, input, null)).status, 403);
  assert.equal((await f.command(id, f.reader, { ...input, draftScope: reader.snapshot.draftScope ?? input.draftScope })).status, 403);
  assert.deepEqual(await f.board(id), untouched);
  await peer.write({ kind: 'update', objectId: to.id, patch: { x: 237 } });
  const moved = await f.board(id);
  assert.equal((await f.command(id, f.owner, input)).status, 409);
  assert.deepEqual(await f.board(id), moved);
  const expected = insert({ ...owner.snapshot, revision: moved.revision }, from, { ...to, x: 237 }, connector);
  const result = await f.command(id, f.owner, expected);
  assert.equal(result.status, 201, result.data?.code);
  const current = await f.board(id);
  const { stepId, requestId } = result.data.receipt;

  const other = await f.install([newShape(0, 'Autre tableau')]);
  const target = await f.open(other);
  const linkedId = randomUUID();
  const linked = await f.call(f.owner, path(other) + '/synced-copies', 'POST',
    { id: linkedId, sourceBoardId: id, sourceObjectId: stepId, draftScope: target.snapshot.draftScope, x: 24, y: 24 });
  assert.equal(linked.status, 201, linked.data?.code);
  const deniedUndo = await f.command(id, f.owner, inverse('undo', requestId, expected.draftScope));
  assert.equal(deniedUndo.status, 409);
  assert.equal(deniedUndo.data.code, 'connector_step_changed');
  assert.doesNotMatch(JSON.stringify(deniedUndo.data), new RegExp(other + '|' + linkedId, 'u'));
  assert.deepEqual(await f.board(id), current);
  assert.ok((await f.board(other)).objects.some(object => object.id === linkedId));

  await target.write({ kind: 'delete', objectId: linkedId });
  const done = await f.command(id, f.owner, inverse('undo', requestId, expected.draftScope));
  assert.equal(done.status, 200, done.data?.code);
  assert.deepEqual((await f.board(id)).objects, moved.objects);
});

test('a late SQLite failure leaves no new shape, connector, receipt or board revision', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const [from, to, connector] = scene();
  const id = await f.install([from, to, connector]);
  const owner = await f.open(id);
  const before = await f.board(id);
  const input = insert(owner.snapshot, from, to, connector);
  const db = new DatabaseSync(f.database.path);
  try {
    db.exec("CREATE TRIGGER reject_test_connector BEFORE INSERT ON board_objects WHEN json_extract(NEW.payload, '$.type') = 'connector' BEGIN SELECT RAISE(ABORT, 'fixture'); END");
    const refused = await f.command(id, f.owner, input);
    assert.equal(refused.status, 500);
    assert.deepEqual(await f.board(id), before);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_connector_step_receipts').get().total, 0);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_operations WHERE operation_id = ?').get(input.requestId).total, 0);
    db.exec('DROP TRIGGER reject_test_connector');
    assert.equal((await f.command(id, f.owner, input)).status, 201);
  } finally { db.close(); }
});

test('replication restriction leaves the graph editable and the step command reserved to the owner', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const created = await f.call(f.owner, '/api/organizations', 'POST', { name: 'Organisation diagrammes' });
  assert.equal(created.status, 201);
  const org = '/api/organizations/' + created.data.organization.id;
  const space = await f.call(f.owner, org + '/spaces', 'POST', { name: 'Diagrammes privés' });
  assert.equal(space.status, 201);
  const members = await f.call(f.owner, org + '/invites', 'POST');
  assert.equal(members.status, 201);
  assert.equal((await f.call(f.editor, '/api/organization-invites/redeem', 'POST', { token: members.data.token })).status, 200);
  const spaceId = space.data.space.id;
  assert.equal((await f.call(f.owner, '/api/spaces/' + spaceId + '/members/' + f.editor.id, 'PUT', { role: 'editor' })).status, 200);
  const label = { id: 'restricted', name: 'Réplication réservée', color: 'red', description: '', guidelineUrl: null, restrictReplication: true };
  const draft = await f.call(f.owner, org + '/classification', 'PUT', { expectedVersion: 0, catalog: { defaultId: label.id, labels: [label] } });
  assert.equal(draft.status, 200, draft.data?.code);
  assert.equal((await f.call(f.owner, org + '/classification/publish', 'POST', { expectedVersion: draft.data.state.version })).status, 200);
  const board = await f.call(f.owner, '/api/boards', 'POST', { name: 'Liaison classifiée', spaceId });
  assert.equal(board.status, 201);
  const id = board.data.board.id;
  const owner = await f.open(id);
  const [from, to, connector] = scene();
  for (const object of [from, to, connector]) await owner.write({ kind: 'create', object });
  const peer = await f.open(id, f.editor);
  const before = await f.board(id);
  const denied = await f.command(id, f.editor, insert(peer.snapshot, from, to, connector));
  assert.equal(denied.status, 403);
  assert.equal(denied.data.code, 'board_replication_restricted');
  assert.deepEqual(await f.board(id), before);
  const allowed = await f.command(id, f.owner, insert({ ...owner.snapshot, revision: before.revision }, from, to, connector));
  assert.equal(allowed.status, 201, allowed.data?.code);
  const rejectedUndo = await f.command(id, f.editor, inverse('undo', allowed.data.receipt.requestId, peer.snapshot.draftScope));
  assert.equal(rejectedUndo.status, 403);
  assert.equal(rejectedUndo.data.code, 'board_replication_restricted');
  assert.equal((await f.board(id)).revision, before.revision + 3);
});

test('a private workshop fences both fresh connector commands and existing receipts until closure', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const [from, to, connector] = scene();
  const id = await f.install([from, to, connector]);
  await f.share(id, f.reader, 'viewer');
  const owner = await f.open(id);
  const input = insert(owner.snapshot, from, to, connector);
  const inserted = await f.command(id, f.owner, input);
  assert.equal(inserted.status, 201, inserted.data?.code);
  const undo = inverse('undo', inserted.data.receipt.requestId, input.draftScope);
  const workshopPath = path(id) + '/private-workshop';
  const round = await f.call(f.owner, workshopPath, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  const during = await f.board(id);
  for (const command of [input, undo]) {
    const blocked = await f.command(id, f.owner, command);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.code, 'connector_step_private_workshop');
    assert.equal(Object.hasOwn(blocked.data, 'receipt'), false);
  }
  const viewer = await f.command(id, f.reader, input);
  assert.equal(viewer.status, 403);
  assert.notEqual(viewer.data.code, 'connector_step_private_workshop');
  assert.deepEqual(await f.board(id), during);
  const closed = await f.call(f.owner, workshopPath, 'POST', { action: 'close', roundId: round.data.round.id });
  assert.equal(closed.status, 200);
  assert.deepEqual((await f.command(id, f.owner, input)).data.receipt, inserted.data.receipt);
  assert.deepEqual(await f.board(id), during);
  assert.equal((await f.command(id, f.owner, undo)).status, 200);
  assert.equal((await f.board(id)).revision, during.revision + 3);
});
