import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createLiveSnapshotEncoder, snapshotParts } from '../../server/live-snapshot.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

test('a scene encodes as valid JSON when the metadata envelope is empty', () => {
  const encode = createLiveSnapshotEncoder();
  const objects = [];
  assert.equal(encode({ objects }), '{"objects":[]}');
  assert.equal(encode({ objects, omitted: undefined }), '{"objects":[]}');
  assert.deepEqual(JSON.parse(encode({ objects: [{ text: 'Été 🙂' }] })), { objects: [{ text: 'Été 🙂' }] });
});

test('les morceaux d’un contenu complet forment le même message, et la scène n’est pas recopiée', () => {
  const objects = [{ text: 'Été 🙂' }], scene = Buffer.from(JSON.stringify(objects));
  const parts = snapshotParts({ type: 'snapshot', revision: 3, omitted: undefined }, scene);
  assert.equal(parts[1], scene);
  assert.deepEqual(JSON.parse(parts.map(String).join('')), { type: 'snapshot', revision: 3, objects });
});

test('a shared scene encodes once without caching private or optional metadata', () => {
  const encode = createLiveSnapshotEncoder();
  const scene = [{ text: 'Été 😀 中 \u2028 \ud800 "objects": <&>\n', position: [1, null] }];
  let encodes = 0;
  Object.defineProperty(scene, 'toJSON', { value() { encodes += 1; return Array.from(this); } });
  const owner = {
    type: 'snapshot', board: { role: 'owner' }, draftScope: 'owner-scope',
    revision: 1, objects: scene, members: [{ email: 'reader@example.test' }], comments: [],
    boardNoteGrants: true, organizationProofRemainingMs: 1200,
  };
  const editor = {
    ...owner, board: { role: 'editor' }, draftScope: 'editor-scope',
    members: [{ email: '' }], boardNoteGrants: undefined, organizationProofRemainingMs: 750,
  };
  const expected = [owner, editor].map(snapshot => JSON.stringify(snapshot));
  encodes = 0;
  [owner, editor].forEach((snapshot, index) => {
    const actual = encode(snapshot);
    assert.deepEqual(JSON.parse(actual), JSON.parse(expected[index]));
    assert.equal(Buffer.byteLength(actual), Buffer.byteLength(expected[index]));
  });
  assert.equal(encodes, 1);

  const changed = { ...owner, revision: 2, objects: [{ text: 'Suite' }] };
  assert.deepEqual(JSON.parse(encode(changed)), changed);
  assert.deepEqual(JSON.parse(encode(owner)), JSON.parse(expected[0]));
});

test('the scene cache has four insertions and ignores over-limit UTF-8 scenes', () => {
  const encode = createLiveSnapshotEncoder();
  const envelope = objects => ({ type: 'snapshot', objects, revision: 1 });
  let firstEncodes = 0;
  const first = [];
  Object.defineProperty(first, 'toJSON', { value() { firstEncodes += 1; return []; } });
  encode(envelope(first));
  for (let index = 0; index < 3; index += 1) encode(envelope([{ index }]));
  encode(envelope(first));
  assert.equal(firstEncodes, 1);
  encode(envelope([{ index: 4 }]));
  encode(envelope(first));
  assert.equal(firstEncodes, 2);

  let oversizedEncodes = 0;
  const oversized = [{ text: '中'.repeat(2 * 1024 * 1024) }];
  Object.defineProperty(oversized, 'toJSON', { value() { oversizedEncodes += 1; return Array.from(this); } });
  encode(envelope(oversized));
  encode(envelope(oversized));
  assert.equal(oversizedEncodes, 2);
});

test('an admitted owner and reader get the current scene in text frames with distinct metadata', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const clients = [];
  t.after(async () => {
    try { await Promise.all(clients.map(client => client.close())); } finally {
      try { await app.close(); } finally { await database.close(); }
    }
  });
  const [owner, reader] = await Promise.all([account(app.url, 'Owner test'), account(app.url, 'Reader test')]);
  const created = await request(app.url, '/api/boards', { method: 'POST', cookie: owner.cookie, body: { name: 'Snapshot test' } });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const path = '/api/boards/' + boardId;
  assert.equal((await request(app.url, path + '/share', { method: 'POST', cookie: owner.cookie,
    body: { email: reader.email, role: 'viewer' } })).status, 200);

  async function connect(actor) {
    const client = connectBoard(app.url, boardId, actor.cookie);
    clients.push(client);
    const framing = [];
    client.socket.on('message', (_, isBinary) => framing.push(isBinary));
    const snapshot = await client.next(frame => frame.type === 'snapshot');
    assert.equal(framing[0], false);
    return { client, snapshot };
  }

  const writer = await connect(owner);
  const object = { type: 'sticky', id: randomUUID(), x: 0, y: 0, w: 240, h: 160, text: 'Été 😀 "𐐷"' };
  const id = randomUUID();
  writer.client.send({ type: 'op', draftScope: writer.snapshot.draftScope, op: { id, kind: 'create', object } });
  const saved = await writer.client.next(frame => frame.type === 'op' && frame.op.id === id);
  const [freshOwner, freshReader] = await Promise.all([connect(owner), connect(reader)]);
  for (const { snapshot } of [freshOwner, freshReader]) {
    assert.equal(snapshot.revision, saved.revision);
    assert.deepEqual(snapshot.objects, [saved.op.object]);
    assert.equal(snapshot.tableFieldEdits, true);
    assert.equal(snapshot.tableRowFormulas, true);
    assert.equal(snapshot.tableRowRelations, true);
    assert.equal(snapshot.nativeTableFieldArchive, true);
    assert.ok(!Object.hasOwn(snapshot, 'organizationProofRemainingMs'));
  }
  assert.equal(freshOwner.snapshot.board.role, 'owner');
  assert.equal(freshOwner.snapshot.draftScope, writer.snapshot.draftScope);
  assert.equal(freshOwner.snapshot.members.find(member => member.userId === reader.id).email, reader.email);
  assert.equal(freshReader.snapshot.board.role, 'viewer');
  assert.ok(!Object.hasOwn(freshReader.snapshot, 'draftScope'));
  assert.equal(freshReader.snapshot.members.find(member => member.userId === owner.id).email, '');
});

test('removing an assignee invalidates the encoded scene without changing the canvas revision', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const clients = [];
  t.after(async () => {
    try { await Promise.all(clients.map(client => client.close())); } finally {
      try { await app.close(); } finally { await database.close(); }
    }
  });
  const [owner, assignee] = await Promise.all([account(app.url, 'Owner test'), account(app.url, 'Assignee test')]);
  const created = await request(app.url, '/api/boards', {
    method: 'POST', cookie: owner.cookie, body: { name: 'Snapshot assignment test' },
  });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const path = '/api/boards/' + boardId;
  assert.equal((await request(app.url, path + '/share', { method: 'POST', cookie: owner.cookie,
    body: { email: assignee.email, role: 'viewer' } })).status, 200);

  async function connect(actor) {
    const client = connectBoard(app.url, boardId, actor.cookie);
    clients.push(client);
    return { client, snapshot: await client.next(frame => frame.type === 'snapshot') };
  }
  const [writer, member] = await Promise.all([connect(owner), connect(assignee)]);
  assert.equal(member.snapshot.board.role, 'viewer');
  const card = { type: 'card', id: randomUUID(), x: 10, y: 20, w: 228, h: 125, text: 'Préparer la recette', cardPriority: 'high' };
  const id = randomUUID();
  writer.client.send({ type: 'op', draftScope: writer.snapshot.draftScope,
    op: { id, kind: 'create', object: { ...card, cardAssigneeId: assignee.id } } });
  const saved = await writer.client.next(frame => frame.type === 'op' && frame.op.id === id);
  const warm = await connect(owner);
  assert.equal(warm.snapshot.revision, saved.revision);
  assert.deepEqual(warm.snapshot.objects, [{ ...card, cardAssigneeId: assignee.id }]);
  assert.ok(warm.snapshot.members.some(item => item.userId === assignee.id));

  const closed = once(member.client.socket, 'close');
  assert.equal((await request(app.url, path + '/share?email=' + encodeURIComponent(assignee.email),
    { method: 'DELETE', cookie: owner.cookie })).status, 200);
  assert.equal((await closed)[0], 1008);
  const current = await connect(owner);
  assert.equal(current.snapshot.revision, warm.snapshot.revision);
  assert.equal(current.snapshot.board.role, 'owner');
  assert.equal(current.snapshot.draftScope, warm.snapshot.draftScope);
  assert.deepEqual(current.snapshot.objects, [card]);
  assert.ok(!current.snapshot.members.some(item => item.userId === assignee.id));
});
