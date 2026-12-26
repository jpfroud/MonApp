import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { connectorAttachmentAnchor } from '../../server/connector-attachments.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => '/api/boards/' + id;
const newShape = (x, y, text) => ({ id: randomUUID(), type: 'rect', shape: 'rectangle', x, y, w: 96, h: 68, text });
const from = newShape(0, 0, 'Départ');
const to = newShape(240, 0, 'Arrivée');
const targets = [newShape(120, 160, 'Étape cuivre'), newShape(365, 140, 'Étape cobalt')];
const connector = { id: randomUUID(), type: 'connector', x: 48, y: 34, w: 240, h: 0,
  fromId: from.id, toId: to.id, text: 'Dépendance de livraison', stroke: '#3865a4', strokeWidth: 3,
  lineRoute: 'elbow', lineAnchors: 'outline', linePattern: 'dotted', lineStartArrow: 'none', lineEndArrow: 'arrow',
  points: [{ x: 0, y: 0 }, { x: 240, y: 0 }] };
const byId = (snapshot, id) => snapshot.objects.find(object => object.id === id);
const visible = ({ revision, objects }) => ({ revision, objects });
const inverse = (action, previousRequestId, draftScope) => ({ action, requestId: randomUUID(), previousRequestId, draftScope });

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const readerSockets = [];
  t.after(async () => {
    try { await Promise.all(readerSockets.map(socket => socket.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Nora', 'Yaël'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, pin = user.id) => request(app.url, path, {
    cookie: user.cookie, method, body, headers: pin === null ? {} : { 'X-Canevif-Account': pin },
  });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Raccord de recette', objects: [from, to, ...targets, connector] });
  assert.equal(imported.status, 201, imported.data?.message);
  const { id } = imported.data.board;
  const path = boardPath(id);
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, path + '/share', 'POST', { email: member.email, role })).status, 200);
  }
  async function scene(user = owner) {
    const response = await call(user, path);
    assert.equal(response.status, 200);
    return response.data;
  }
  async function readLive() {
    const socket = connectBoard(app.url, id, viewer.cookie, [['account', viewer.id]]);
    readerSockets.push(socket);
    await socket.open;
    await socket.next(message => message.type === 'snapshot');
    return (revision) => socket.next(message => message.type === 'op' && message.revision === revision);
  }
  function generation() {
    const databaseRead = new DatabaseSync(database.path, { readOnly: true });
    try {
      return databaseRead.prepare('SELECT created_revision FROM board_objects WHERE board_id = ? AND id = ?')
        .get(id, connector.id).created_revision;
    } finally { databaseRead.close(); }
  }
  return { owner, editor, viewer, scene, readLive, generation,
    command: (user, input, pin) => call(user, path + '/connector-attachments', 'POST', input, pin),
    workshop: body => call(owner, path + '/private-workshop', 'POST', body),
  };
}

function reattach(snapshot, destinationId, end = 'to') {
  const line = byId(snapshot, connector.id);
  return { action: 'reattach', requestId: randomUUID(), draftScope: snapshot.draftScope, connectorId: line.id,
    observedRevision: snapshot.revision, end, destinationId,
    anchor: connectorAttachmentAnchor(line, byId(snapshot, line.fromId), byId(snapshot, line.toId), byId(snapshot, destinationId)),
  };
}

test('only one concurrent connector attachment commits and its exact history remains available to the author', async t => {
  const f = await fixture(t);
  const [initial, editorInitial, read] = await Promise.all([f.scene(), f.scene(f.editor), f.readLive()]);
  const before = visible(initial);
  const originalGeneration = f.generation();
  const competitors = [[f.owner, reattach(initial, targets[0].id)], [f.editor, reattach(editorInitial, targets[1].id)]];
  const [owner, input] = competitors[0];
  assert.equal((await f.command(owner, input, null)).status, 403);
  assert.equal((await f.command(f.viewer, input)).status, 403);
  const badAnchor = { ...input, requestId: randomUUID(), anchor: competitors[1][1].anchor };
  const stale = await f.command(owner, badAnchor);
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'connector_attachment_changed');
  assert.deepEqual(visible(await f.scene()), before);

  const raced = await Promise.all(competitors.map(async ([actor, command]) => [actor, command, await f.command(actor, command)]));
  assert.deepEqual(raced.map(([, , response]) => response.status).sort(), [201, 409], JSON.stringify(raced.map(([, , response]) => response.data)));
  const [[actor, command, applied]] = raced.filter(([, , response]) => response.status === 201);
  const [[, , denied]] = raced.filter(([, , response]) => response.status === 409);
  assert.equal(denied.data.code, 'connector_attachment_changed');
  const { receipt } = applied.data;
  assert.deepEqual(receipt, { requestId: command.requestId, connectorId: connector.id, revision: initial.revision + 1 });
  const { op } = await read(receipt.revision);
  assert.deepEqual(Object.keys(op).sort(), ['id', 'kind', 'objectId', 'patch']);
  assert.equal(op.kind, 'update');
  assert.equal(op.objectId, connector.id);
  assert.equal(op.patch.toId, command.destinationId);
  const after = visible(await f.scene(f.viewer));
  assert.deepEqual(after, { revision: receipt.revision, objects: before.objects.map(object =>
    object.id === connector.id ? { ...object, ...op.patch } : object) });
  const changed = byId(after, connector.id);
  for (const key of ['stroke', 'strokeWidth', 'text', 'lineAnchors', 'lineRoute', 'linePattern', 'lineStartArrow', 'lineEndArrow']) {
    assert.equal(changed[key], connector[key]);
  }
  assert.equal(f.generation(), originalGeneration);
  const replay = await f.command(actor, command);
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.data.receipt, receipt);
  assert.deepEqual(visible(await f.scene()), after);

  const undo = inverse('undo', receipt.requestId, command.draftScope);
  const reverted = await f.command(actor, undo);
  assert.equal(reverted.status, 200, reverted.data?.message);
  const undone = reverted.data.receipt;
  assert.equal(undone.revision, receipt.revision + 1);
  assert.equal((await read(undone.revision)).op.patch.toId, to.id);
  assert.deepEqual(visible(await f.scene()), { revision: undone.revision, objects: before.objects });
  assert.deepEqual((await f.command(actor, undo)).data.receipt, undone);
  const redo = inverse('redo', undone.requestId, command.draftScope);
  const replayed = await f.command(actor, redo);
  assert.equal(replayed.status, 200, replayed.data?.message);
  const redone = replayed.data.receipt;
  assert.equal(redone.revision, undone.revision + 1);
  assert.equal((await read(redone.revision)).op.patch.toId, command.destinationId);
  assert.deepEqual(visible(await f.scene()), { revision: redone.revision, objects: after.objects });
  assert.deepEqual((await f.command(actor, redo)).data.receipt, redone);
  assert.equal(f.generation(), originalGeneration);
});

test('connector attachment is refused during a private workshop without a scene mutation', async t => {
  const f = await fixture(t);
  const planned = reattach(await f.scene(), targets[0].id, 'from');
  const round = await f.workshop({ action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  const baseline = visible(await f.scene());
  const blocked = await f.command(f.owner, planned);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.code, 'connector_attachment_unavailable');
  assert.deepEqual(visible(await f.scene()), baseline);
});

test('successive attachments can be undone and redone in order without branching a consumed receipt', async t => {
  const f = await fixture(t);
  const start = await f.scene();
  const submit = async (input, status = 200) => {
    const response = await f.command(f.owner, input);
    assert.equal(response.status, status, response.data?.message);
    return response.data.receipt;
  };
  const first = await submit(reattach(start, targets[0].id), 201);
  const intermediate = await f.scene();
  const second = await submit(reattach(intermediate, targets[1].id, 'from'), 201);
  const final = await f.scene();
  const undoSecond = await submit(inverse('undo', second.requestId, start.draftScope));
  assert.deepEqual((await f.scene()).objects, intermediate.objects);
  const undoFirst = await submit(inverse('undo', first.requestId, start.draftScope));
  assert.deepEqual((await f.scene()).objects, start.objects);
  await submit(inverse('redo', undoFirst.requestId, start.draftScope));
  assert.deepEqual((await f.scene()).objects, intermediate.objects);
  const redoSecond = await submit(inverse('redo', undoSecond.requestId, start.draftScope));
  assert.deepEqual((await f.scene()).objects, final.objects);
  const branched = await f.command(f.owner, inverse('undo', second.requestId, start.draftScope));
  assert.equal(branched.status, 409);
  assert.equal(branched.data.code, 'connector_attachment_changed');
  assert.equal((await f.scene()).revision, redoSecond.revision);
});
