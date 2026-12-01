import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';
import { createStore } from '../../server/store.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const frame = { id: 'cadre', type: 'frame', x: 0, y: 0, w: 600, h: 400 };
const otherFrame = { ...frame, id: 'autre-cadre', x: 800 };
const shape = { id: 'ellipse', type: 'ellipse', x: 50, y: 60, w: 120, h: 80, frameParentId: frame.id };
const other = { ...shape, id: 'rectangle', type: 'rect', x: 240 };
const connector = { id: 'liaison', type: 'connector', x: 110, y: 100, w: 190, h: 0, fromId: shape.id, toId: other.id };
const objects = [frame, otherFrame, shape, other, connector];

async function fixture(t, imported = objects) {
  const database = await temporaryDatabase();
  const sockets = [];
  let app;
  const start = () => startServer(database.path, { secureCookies: false, staticDir: null });
  async function stop() {
    try { await Promise.all(sockets.splice(0).map(live => live.close())); }
    finally { await app?.close(); }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  app = await start();
  const [owner, editor, reader] = await Promise.all(['Lou', 'Yaël', 'Nora'].map(name => account(app.url, name)));
  const call = (path, method = 'GET', body, user = owner) => request(app.url, path, {
    cookie: user.cookie, method, body, headers: { 'X-MonApp-Account': user.id },
  });
  const response = await call('/api/boards/import', 'POST', { name: 'Diagramme de recette', objects: imported });
  assert.equal(response.status, 201);
  const boardId = response.data.board.id;
  const path = '/api/boards/' + boardId;
  async function grant(user, role) {
    assert.equal((await call(path + '/share', 'POST', { email: user.email, role })).status, 200);
  }
  await grant(editor, 'editor');
  await grant(reader, 'viewer');
  async function open(user = owner) {
    const live = connectBoard(app.url, boardId, user.cookie, [['account', user.id]]);
    sockets.push(live);
    await live.open;
    const initial = await live.next(event => event.type === 'snapshot');
    return { live, initial, scope: initial.draftScope };
  }
  async function snapshot() {
    const result = await call(path);
    assert.equal(result.status, 200);
    return result.data;
  }
  return { owner, editor, reader, path, boardId, call, open, grant, snapshot,
    async restart() { await stop(); app = await start(); } };
}

function move(scope, seen, object = shape, patch = { x: object.x + 25, y: object.y - 20 }) {
  return { type: 'op-diagram-move', draftScope: scope, op: {
    id: randomUUID(), kind: 'update', objectId: object.id, patch,
    expectedDiagramMove: { frameId: object.frameParentId ?? frame.id, observedRevision: seen, x: object.x, y: object.y },
  } };
}

async function ordinary(client, body) {
  const op = { id: randomUUID(), ...body };
  client.live.send({ type: 'op', draftScope: client.scope, op });
  const result = await client.live.next(event => event.type === 'op' && event.op.id === op.id || event.opId === op.id);
  assert.equal(result.type, 'op', result.code);
  return result;
}

async function reject(client, command, expected) {
  client.live.send(command);
  const result = await client.live.next(event => command.operations
    ? event.type === 'batch-error' && event.id === command.id
    : event.type === 'error' && event.opId === command.op.id);
  assert.equal(result.code, expected);
}

test('diagram moves adjust only the native position and replay one durable receipt', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const [writer, witness] = await Promise.all([f.open(f.editor), f.open(f.reader)]);
  assert.equal(writer.initial.diagramMoves, true);
  assert.equal(witness.initial.diagramMoves, true);
  assert.equal(writer.initial.revision, 0);
  assert.equal(witness.initial.board.role, 'viewer');
  const command = move(writer.scope, writer.initial.revision);
  const packets = [];
  witness.live.socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    if (message.type === 'op') packets.push(message);
    if (message.type === 'ops') packets.push(...message.operations);
  });
  writer.live.send(command);
  const applied = await witness.live.next(event => event.type === 'op' && event.op.id === command.op.id);
  const { expectedDiagramMove, ...publicOp } = command.op;
  assert.deepEqual(applied, { type: 'op', revision: 1, userId: f.editor.id, op: publicOp });

  writer.live.send(command);
  assert.deepEqual(await writer.live.next(event => event.type === 'ack' && event.opId === command.op.id),
    { type: 'ack', opId: command.op.id, revision: 1 });
  await reject(writer, { ...command, op: { ...command.op, expectedDiagramMove: { ...expectedDiagramMove, x: 51 } } }, 'operation_id_conflict');
  const after = await f.snapshot();
  assert.equal(after.revision, 1);
  assert.deepEqual(after.objects, writer.initial.objects.map(object => object.id === shape.id ? { ...object, ...publicOp.patch } : object));

  const barrier = await ordinary(writer, { kind: 'update', objectId: other.id, patch: { x: other.x + 1 } });
  assert.equal((await witness.live.next(event => event.type === 'op' && event.op.id === barrier.op.id)).revision, 2);
  assert.equal(packets.filter(event => event.op.id === command.op.id).length, 1);

  await f.restart();
  const reopened = await f.open(f.editor);
  assert.equal(reopened.scope, writer.scope);
  reopened.live.send(command);
  assert.deepEqual(await reopened.live.next(event => event.type === 'ack' && event.opId === command.op.id),
    { type: 'ack', opId: command.op.id, revision: 1 });
  const persisted = await f.snapshot();
  assert.equal(persisted.revision, 2);
  assert.deepEqual(persisted.objects.find(object => object.id === shape.id), after.objects.find(object => object.id === shape.id));
});

test('only the dedicated envelope can move a current directly attached shape', { timeout: 12_000 }, async t => {
  const grouped = { ...other, id: 'forme-groupee', groupId: 'groupe' };
  const mindMapRoot = { ...other, id: 'noeud-carte-mentale', mindMapParentId: null };
  const nested = { ...frame, id: 'cadre-enfant', frameParentId: frame.id, x: 20, w: 300, h: 170 };
  const descendant = { ...shape, id: 'forme-descendante', frameParentId: nested.id };
  const f = await fixture(t, [...objects, grouped, mindMapRoot, nested, descendant]);
  const [owner, writer, reader] = await Promise.all([f.open(), f.open(f.editor), f.open(f.reader)]);
  const before = await f.snapshot();
  await reject(reader, move(writer.scope, 0), 'forbidden');
  await reject(writer, move(owner.scope, 0), 'write_scope_changed');
  await reject(writer, move(undefined, 0), 'invalid_request');
  const legacy = move(writer.scope, 0);
  await reject(writer, { ...legacy, type: 'op' }, 'invalid_request');
  const { expectedDiagramMove, ...ordinaryOp } = move(writer.scope, 0).op;
  await reject(writer, { type: 'op', draftScope: writer.scope, op: ordinaryOp, expectedDiagramMove }, 'invalid_request');
  await reject(writer, { type: 'op-batch', draftScope: writer.scope, id: randomUUID(), operations: [move(writer.scope, 0).op] }, 'invalid_request');
  await reject(writer, { ...move(writer.scope, 0), op: { ...ordinaryOp, id: randomUUID() } }, 'invalid_request');
  await reject(writer, move(writer.scope, 0, shape, { x: 1e9, y: 60 }), 'invalid_request');
  await reject(writer, move(writer.scope, 0, shape, { x: 56, y: 60, w: 150 }), 'invalid_request');
  await reject(writer, move(writer.scope, 1), 'object_replaced');
  await reject(writer, move(writer.scope, 0, { ...shape, x: -40 }), 'frame_layout_changed');
  await reject(writer, move(writer.scope, 0, { ...descendant, frameParentId: frame.id }), 'frame_layout_changed');
  await reject(writer, move(writer.scope, 0, grouped), 'invalid_request');
  await reject(writer, move(writer.scope, 0, mindMapRoot), 'invalid_request');
  await reject(writer, move(writer.scope, 0, connector), 'invalid_request');
  assert.deepEqual(await f.snapshot(), before);

  await ordinary(owner, { kind: 'update', objectId: frame.id, patch: { locked: true } });
  await reject(writer, move(writer.scope, 1), 'object_locked');
  await ordinary(owner, { kind: 'update', objectId: frame.id, patch: { locked: false } });
  await ordinary(owner, { kind: 'update', objectId: shape.id, patch: { locked: true } });
  await reject(writer, move(writer.scope, 3), 'object_locked');
  await ordinary(owner, { kind: 'update', objectId: shape.id, patch: { locked: false } });

  const concurrent = move(writer.scope, 4);
  await ordinary(owner, { kind: 'update', objectId: shape.id, patch: { x: shape.x + 1 } });
  await reject(writer, concurrent, 'frame_layout_changed');
  const replaced = move(writer.scope, 5, { ...shape, x: shape.x + 1 });
  // The replacement has exactly the position and frame observed by the delayed gesture.
  await ordinary(owner, { kind: 'delete', objectId: shape.id });
  await ordinary(owner, { kind: 'create', object: { ...shape, x: shape.x + 1 } });
  await reject(writer, replaced, 'object_replaced');
  const final = await f.snapshot();
  assert.equal(final.revision, 7);
  assert.equal(final.objects.find(object => object.id === shape.id).x, shape.x + 1);
});

test('a private workshop or a linked copy blocks new diagram moves', { timeout: 12_000 }, async t => {
  const original = { id: 'source', type: 'sticky', text: 'Source de recette', x: 30, y: 40, w: 180, h: 110 };
  const f = await fixture(t, [...objects, original]);
  const [owner, writer] = await Promise.all([f.open(), f.open(f.editor)]);
  const accepted = move(writer.scope, 0);
  writer.live.send(accepted);
  assert.equal((await writer.live.next(event => event.type === 'op' && event.op.id === accepted.op.id)).revision, 1);
  const workshop = f.path + '/private-workshop';
  const opened = await f.call(workshop, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(opened.status, 200);
  await reject(writer, move(writer.scope, 1, { ...shape, ...accepted.op.patch }), 'diagram_move_private_workshop');
  writer.live.send(accepted);
  assert.equal((await writer.live.next(event => event.type === 'ack' && event.opId === accepted.op.id)).revision, 1);
  assert.equal((await f.snapshot()).revision, 1);
  assert.equal((await f.call(workshop, 'POST', { action: 'close', roundId: opened.data.round.id })).status, 200);

  const source = await f.call('/api/boards/import', 'POST', { name: 'Origine synthétique', objects: [original] });
  assert.equal(source.status, 201);
  const id = randomUUID();
  const linked = await f.call(f.path + '/synced-copies', 'POST', {
    id, sourceBoardId: source.data.board.id, sourceObjectId: original.id, draftScope: owner.scope, x: 340, y: 240,
  });
  assert.equal(linked.status, 201);
  const copy = (await f.snapshot()).objects.find(object => object.id === id);
  assert.equal(copy.type, 'rect');
  await ordinary(owner, { kind: 'update', objectId: id, patch: { frameParentId: frame.id },
    expectedFrameLayout: { x: copy.x, y: copy.y, parentId: null } });
  const before = await f.snapshot();
  await reject(writer, move(writer.scope, before.revision, { ...copy, frameParentId: frame.id }), 'synced_copy_read_only');
  assert.deepEqual(await f.snapshot(), before);
});

test('a diagram move checks the current session and organization proof before returning any receipt', async t => {
  const database = await temporaryDatabase();
  t.after(database.close);
  const createdAt = Math.floor(Date.now() / 1000) * 1000;
  const expiresAt = createdAt + 600_000;
  const originalHash = '1'.repeat(64);
  const verifiedHash = '2'.repeat(64);
  const issuer = 'https://identite.recette.example.test/oidc';
  const subject = 'owner-fixture';
  const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({
    issuer, publicOrigin: 'https://monapp.recette.example.test', clientId: 'diagram-move-fixture',
  }) };
  let now = createdAt;
  const bootstrap = createStore(database.path);
  let owner, organization, board;
  try {
    owner = bootstrap.createUser('Propriétaire de recette', 'gestionnaire@example.test', 'fixture-unused');
    organization = bootstrap.organizations.create(owner.id, 'Organisation de recette');
    const space = bootstrap.organizations.createSpace(organization.id, owner.id, 'Espace de recette');
    board = bootstrap.importBoard(owner.id, 'Diagramme protégé', objects, {
      placement: { organizationId: organization.id, spaceId: space.id }, auditType: 'board.created',
    });
    bootstrap.replaceSession(null, originalHash, owner.id, createdAt, expiresAt, 'password');
  } finally { bootstrap.close(); }
  const sql = new DatabaseSync(database.path);
  try {
    sql.exec(organizationSsoPolicySchema);
    sql.prepare(`INSERT INTO organization_sso_policies
      (organization_id,enforced,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds) VALUES (?,1,?,?,?,120)`)
      .run(organization.id, issuer, profile.fingerprint, createdAt / 1000);
    sql.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
      .run(issuer, subject, owner.id, new Date(createdAt).toISOString());
  } finally { sql.close(); }

  const store = createStore(database.path, undefined, undefined, undefined, {
    organizationSsoProfile: profile, organizationSsoNow: () => now, organizationSsoRuntime: true,
  });
  try {
    assert.ok(store.replaceVerifiedOidcSession(originalHash, verifiedHash, owner.id, createdAt, expiresAt, {
      issuer, authTime: createdAt / 1000, verifiedAt: createdAt, profileFingerprint: profile.fingerprint,
      subjectFingerprint: organizationSsoSubjectFingerprint(issuer, subject),
    }));
    const principal = { kind: 'member', accountId: owner.id, sessionHash: verifiedHash, accountPins: [owner.id] };
    const { snapshot } = store.liveAdmission(board.id, principal);
    const { op } = move(snapshot.draftScope, snapshot.revision);
    const apply = (operation = op, hash = verifiedHash, proof = principal) =>
      store.applyDiagramMove(board.id, owner.id, operation, snapshot.draftScope, hash, proof);
    assert.throws(() => apply(op, originalHash), { code: 'unauthorized' });
    assert.throws(() => apply(op, verifiedHash, null), { code: 'organization_sso_required' });
    assert.deepEqual(apply(), { duplicate: false, revision: 1 });
    assert.deepEqual(apply(), { duplicate: true, revision: 1 });
    now += 121_000;
    assert.throws(() => apply(), { code: 'organization_sso_required' });
    const fresh = move(snapshot.draftScope, 1, { ...shape, ...op.patch }).op;
    assert.throws(() => apply(fresh), { code: 'organization_sso_required' });
  } finally { store.close(); }

  const readback = new DatabaseSync(database.path, { readOnly: true });
  try {
    assert.equal(readback.prepare('SELECT revision FROM boards WHERE id = ?').get(board.id).revision, 1);
    assert.equal(readback.prepare('SELECT COUNT(*) AS count FROM board_operations WHERE board_id = ?').get(board.id).count, 1);
  } finally { readback.close(); }
});
