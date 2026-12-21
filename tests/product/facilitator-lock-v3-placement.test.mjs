import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { copyFile } from 'node:fs/promises';
import { backupMonApp } from '../../scripts/backup.mjs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { migrateFacilitatorLockV3 } from '../../scripts/migrate-facilitator-lock-v3.mjs';
import { createStore } from '../../server/store.mjs';
import { inspectFacilitatorLocks } from '../../server/facilitator-locks.mjs';
import { organizationSsoPolicySchema, organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-policy.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';
import { visitorSessionHash } from '../../server/visitor-links.mjs';
import { visitorNoteOperation } from '../../server/visitor-note-operations.mjs';

const attestation = { legacyDrained: true, rollbackReady: true };
const capability = ['facilitatorLockV3Placement', '1'];
const rectangle = fields => ({ id: randomUUID(), type: 'rect', text: 'Consigne', x: 0, y: 0, w: 200, h: 120, ...fields });

async function fixture(t) {
  const database = await temporaryDatabase();
  createStore(database.path).close();
  const app = await startServer(database.path, { staticDir: null, rollingAsset: async () => undefined });
  const resources = [app];
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { for (const resource of resources.reverse()) await resource.close(); } finally { await database.close(); } }
  });
  const [owner, editor, viewer, outsider] = await Promise.all(['Nora', 'Sam', 'Ari', 'Lou'].map(name => account(app.url, name)));
  const shape = rectangle({ shape: 'diamond' });
  const second = rectangle({ shape: 'hexagon', x: 220 });
  const ordinary = rectangle({ locked: true, x: -220 });
  const outside = rectangle({ x: 1500 });
  const hidden = rectangle({ opacity: 0 });
  const frame = { ...rectangle({ x: 400, w: 300, h: 260 }), type: 'frame' };
  const nested = rectangle({ x: 455, y: 40, frameParentId: frame.id });
  const note = { ...rectangle({ x: -80 }), type: 'sticky' };
  const payload = { name: 'Protection de formes', objects: [shape, second, ordinary, outside, hidden, frame, nested, note] };
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: payload });
  assert.equal(imported.status, 201, imported.data?.code);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  const call = (actor, suffix, method = 'GET', body, headers = {}, url = app.url) => request(url, path + suffix, {
    cookie: actor.cookie, method, body, headers: { 'X-MonApp-Account': actor.id, ...headers },
  });
  assert.equal((await call(owner, '/share', 'POST', { email: editor.email, role: 'editor' })).status, 200);
  assert.equal((await call(owner, '/share', 'POST', { email: viewer.email, role: 'viewer' })).status, 200);
  async function connect(actor, query = [capability, ['facilitatorLockV3Release', '1']], url = app.url) {
    const socket = connectBoard(url, boardId, actor.cookie, [['account', actor.id], ...query]);
    sockets.push(socket);
    await socket.open;
    return { socket, snapshot: await socket.next(message => message.type === 'snapshot') };
  }
  const activate = () => migrateFacilitatorLockV3(database.path, join(dirname(database.path), 'before.sqlite'), attestation);
  const statePath = target => `/object-lock/${target.id}?v3=1`;
  const scopeHeaders = live => ({ 'X-MonApp-Draft-Scope': live.snapshot.draftScope });
  const read = (actor, live, target, url) => call(actor, statePath(target), 'GET', undefined, scopeHeaders(live), url);
  const command = (live, generation, token = null, mode = 'facilitator') => ({ operationId: randomUUID(), draftScope: live.snapshot.draftScope,
    expectedGeneration: generation, expectedToken: token, mode });
  const patch = async (live, objectId, patch) => {
    const op = { id: randomUUID(), kind: 'update', objectId, patch };
    live.socket.send({ type: 'op', draftScope: live.snapshot.draftScope, op });
    return live.socket.next(message => message.op?.id === op.id || message.opId === op.id);
  };
  return { database, app, resources, owner, editor, viewer, outsider, shape, second, ordinary, outside, hidden, nested, note, boardId,
    call, connect, activate, statePath, read, command, patch, scopeHeaders };
}

test('V3 individual placement is negotiated only after migration, preserves permissions, CAS and ordinary locks', async t => {
  const f = await fixture(t);
  const { owner, editor, viewer, outsider, shape, ordinary, outside, hidden, nested, call, connect, activate, read, command, patch, statePath } = f;
  const before = await connect(owner);
  assert.equal(before.snapshot.facilitatorLockV3Placement, undefined);
  assert.equal((await read(owner, before, shape)).status, 404);
  assert.equal((await call(owner, statePath(shape), 'PUT', command(before, 0))).status, 404);
  assert.deepEqual(await activate(), { migrated: true });
  const live = await connect(owner);
  const peer = await connect(editor);
  assert.equal(live.snapshot.facilitatorLockV3Placement, true);
  assert.equal(peer.snapshot.facilitatorLockV3Placement, true);
  assert.equal((await connect(owner, [capability, capability])).snapshot.facilitatorLockV3Placement, undefined);
  assert.equal((await connect(owner, [])).snapshot.facilitatorLockV3Placement, undefined);
  const readResult = await read(owner, live, shape);
  assert.equal(readResult.status, 200);
  const { generation } = readResult.data;
  assert.equal(readResult.data.mode, 'open');
  assert.equal((await call(owner, statePath(shape))).status, 403);
  assert.equal((await call(owner, statePath(shape), 'GET', undefined, { ...f.scopeHeaders(live), 'X-MonApp-Account': editor.id })).status, 403);
  assert.equal((await read(viewer, live, shape)).status, 403);
  assert.equal((await read(outsider, live, shape)).status, 404);
  assert.deepEqual((await read(editor, peer, shape)).data, { ordinaryUnlockAllowed: false });
  assert.equal((await call(editor, statePath(shape), 'PUT', command(peer, generation))).status, 403);
  assert.equal((await call(owner, statePath(shape), 'PUT', { ...command(live, generation), draftScope: randomUUID() })).status, 403);
  assert.equal((await call(owner, statePath(shape), 'PUT', command(live, generation + 1))).status, 409);
  const ordinaryState = await read(owner, live, ordinary);
  assert.equal(ordinaryState.data.mode, 'ordinary');
  assert.equal((await call(owner, statePath(ordinary), 'PUT', command(live, ordinaryState.data.generation))).status, 409);
  assert.equal((await read(owner, live, hidden)).status, 404);
  assert.equal((await read(owner, live, nested)).status, 404);
  assert.equal((await call(owner, '/appearance/canvas-bounds', 'PATCH', { draftScope: live.snapshot.draftScope, expectedVersion: 0, bounds: { width: 1000, height: 1000 } })).status, 200);
  const outsideState = await read(owner, live, outside);
  assert.equal((await call(owner, statePath(outside), 'PUT', command(live, outsideState.data.generation))).status, 409);
  const round = await call(owner, '/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  assert.equal((await call(owner, statePath(shape), 'PUT', command(live, generation))).status, 409);
  assert.equal((await call(owner, '/private-workshop', 'POST', { action: 'close', roundId: round.data.round.id })).status, 200);
  const operation = command(live, generation);
  const placed = await call(owner, statePath(shape), 'PUT', operation);
  assert.equal(placed.status, 200, placed.data.code);
  const replay = await call(owner, statePath(shape), 'PUT', operation);
  assert.deepEqual(replay.data, placed.data);
  assert.equal((await call(owner, statePath(shape), 'PUT', { ...operation, mode: 'open', expectedToken: randomUUID() })).data.code, 'operation_id_conflict');
  assert.equal((await peer.socket.next(frame => frame.type === 'op' && frame.op?.id === operation.operationId)).op.patch.locked, true);
  assert.deepEqual((await read(editor, peer, shape)).data, { ordinaryUnlockAllowed: false });
  assert.equal((await patch(peer, shape.id, { locked: false })).code, 'object_locked');
  assert.equal((await patch(live, shape.id, { x: 5 })).code, 'object_locked');
  using db = new DatabaseSync(f.database.path, { readOnly: true });
  assert.equal(inspectFacilitatorLocks(db).requiresV3, true);
  assert.equal((await call(owner, '/archive', 'POST')).data.code, 'facilitator_lock_archive_blocked');
});

test('V3 mixed batch placement and receipts stay distinct from V2, and the exact bridge releases active claims after handover', { skip: !process.env.MONAPP_FACILITATOR_V3_BRIDGE }, async t => {
  const f = await fixture(t);
  const { owner, shape, second, note, ordinary, editor, call, connect, activate, patch } = f;
  assert.deepEqual(await activate(), { migrated: true });
  const live = await connect(owner);
  const peer = await connect(editor);
  const selection = targets => ({ draftScope: live.snapshot.draftScope, observedRevision: live.snapshot.revision, objectIds: targets.map(item => item.id) });
  const chosen = selection([shape, second, note, ordinary]);
  const old = await call(owner, '/object-lock?facilitator=1', 'POST', chosen);
  assert.notEqual(old.status, 200);
  const preview = await call(owner, '/object-lock?facilitator=3', 'POST', chosen);
  assert.equal(preview.status, 200, preview.data.code);
  assert.deepEqual(preview.data.preview, { open: 3, ordinary: 1, facilitator: 0, version: preview.data.preview.version });
  assert.equal((await call(editor, '/object-lock?facilitator=3', 'POST', { ...chosen, draftScope: peer.snapshot.draftScope })).status, 403);
  const command = { ...chosen, requestId: randomUUID(), version: preview.data.preview.version, mode: 'facilitator' };
  const placed = await call(owner, '/object-lock?facilitator=3', 'PUT', command);
  assert.equal(placed.status, 201, placed.data.code);
  assert.equal(placed.data.receipt.changed, 3);
  assert.deepEqual((await call(owner, '/object-lock?facilitator=3', 'PUT', command)).data, placed.data);
  assert.equal((await call(owner, '/object-lock?facilitator=1', 'PUT', command)).data.code, 'operation_id_conflict');
  assert.equal((await patch(peer, shape.id, { locked: false })).code, 'object_locked');
  const bridgeModule = await import(pathToFileURL(process.env.MONAPP_FACILITATOR_V3_BRIDGE).href);
  const archive = join(dirname(f.database.path), 'active-v3.sqlite');
  const restored = join(dirname(f.database.path), 'restored-v3.sqlite');
  await backupMonApp(f.database.path, archive);
  await copyFile(archive, restored);
  {
    using archived = new DatabaseSync(archive, { readOnly: true });
    assert.equal(inspectFacilitatorLocks(archived).requiresV3, true);
    assert.equal(archived.prepare('SELECT count(*) AS count FROM board_facilitator_locks').get().count, 3);
  }
  const restoredBridge = bridgeModule.createMonAppServer({ dbPath: restored, authRateLimit: false, staticDir: null });
  restoredBridge.server.listen(0, '127.0.0.1');
  await once(restoredBridge.server, 'listening');
  f.resources.push(restoredBridge);
  const restoredUrl = `http://127.0.0.1:${restoredBridge.server.address().port}`;
  const restoredLive = await connect(owner, undefined, restoredUrl);
  assert.equal(restoredLive.snapshot.facilitatorLockV3Release, true);
  assert.equal(restoredLive.snapshot.facilitatorLockV3Placement, undefined);
  const restoredPath = `/object-lock/${shape.id}?v3-release=1`;
  const restoredState = await call(owner, restoredPath, 'GET', undefined, f.scopeHeaders(restoredLive), restoredUrl);
  assert.equal(restoredState.data.mode, 'facilitator');
  assert.equal((await call(owner, restoredPath, 'PUT', f.command(restoredLive, restoredState.data.generation, restoredState.data.token, 'open'), {}, restoredUrl)).status, 200);
  assert.equal((await patch(restoredLive, second.id, { locked: false })).code, 'object_locked');

  const bridge = bridgeModule.createMonAppServer({ dbPath: f.database.path, authRateLimit: false, staticDir: null, rollingAsset: async () => undefined });
  bridge.server.listen(0, '127.0.0.1');
  await once(bridge.server, 'listening');
  f.resources.push(bridge);
  const bridgeUrl = `http://127.0.0.1:${bridge.server.address().port}`;
  const rollbackLive = await connect(owner, undefined, bridgeUrl);
  assert.equal(rollbackLive.snapshot.facilitatorLockV3Placement, undefined);
  assert.equal(rollbackLive.snapshot.facilitatorLockV3Release, true);
  assert.equal((await call(owner, '/object-lock?facilitator=3', 'PUT', command, {}, bridgeUrl)).status, 404);
  assert.equal((await call(owner, `/object-lock/${shape.id}?v3=1`, 'GET', undefined, f.scopeHeaders(rollbackLive), bridgeUrl)).status, 404);
  assert.equal((await patch(rollbackLive, shape.id, { locked: false })).code, 'object_locked');
  for (const rect of [shape, second]) {
    const path = `/object-lock/${rect.id}?v3-release=1`;
    const state = await call(owner, path, 'GET', undefined, f.scopeHeaders(rollbackLive), bridgeUrl);
    assert.equal(state.data.mode, 'facilitator');
    const release = f.command(rollbackLive, state.data.generation, state.data.token, 'open');
    assert.equal((await call(owner, path, 'PUT', release, {}, bridgeUrl)).status, 200);
    assert.equal((await call(owner, path, 'PUT', release, {}, bridgeUrl)).status, 200);
  }
  using db = new DatabaseSync(f.database.path, { readOnly: true });
  assert.equal(inspectFacilitatorLocks(db).requiresV3, false);
  assert.equal(db.prepare('SELECT count(*) AS count FROM board_facilitator_locks').get().count, 1);
});


test('linked copies and a changed mixed selection cannot be protected', async t => {
  const f = await fixture(t);
  await f.activate();
  const live = await f.connect(f.owner);
  const peer = await f.connect(f.editor);
  const source = rectangle({ text: 'Source de recette' });
  const imported = await request(f.app.url, '/api/boards/import', { cookie: f.owner.cookie, method: 'POST', body: { name: 'Source', objects: [source] } });
  assert.equal(imported.status, 201);
  const copy = { id: randomUUID(), sourceBoardId: imported.data.board.id, sourceObjectId: source.id, draftScope: live.snapshot.draftScope, x: 50, y: 200 };
  const linked = await f.call(f.owner, '/synced-copies', 'POST', copy);
  assert.equal(linked.status, 201, linked.data.code);
  const read = await f.read(f.owner, live, copy);
  assert.equal(read.data.code, 'synced_copy_read_only');
  const before = (await f.call(f.owner, '')).data;
  const selection = { draftScope: live.snapshot.draftScope, observedRevision: before.revision, objectIds: [f.shape.id, f.second.id] };
  const preview = (await f.call(f.owner, '/object-lock?facilitator=3', 'POST', selection)).data.preview;
  assert.equal((await f.patch(peer, f.second.id, { x: 260 })).type, 'op');
  const confirm = { ...selection, version: preview.version, requestId: randomUUID(), mode: 'facilitator' };
  assert.equal((await f.call(f.owner, '/object-lock?facilitator=3', 'PUT', confirm)).data.code, 'facilitator_lock_changed');
  const latest = (await f.call(f.owner, '')).data;
  assert.equal(latest.objects.find(object => object.id === f.shape.id).locked, undefined);
  const linkedBatch = await f.call(f.owner, '/object-lock?facilitator=3', 'POST', { ...selection, observedRevision: latest.revision, objectIds: [f.shape.id, copy.id] });
  assert.equal(linkedBatch.data.code, 'facilitator_lock_changed');
});

test('visitor movement followed by undo invalidates the V3 mixed batch preview', async t => {
  const database = await temporaryDatabase();
  t.after(() => database.close());
  const flags = { visitorLinksEnabled: true, visitorContributionEnabled: true };
  const seed = createStore(database.path, undefined, undefined, undefined, flags);
  const owner = seed.createUser('Animation', 'visitor-v3@example.test', 'fixture-unused');
  const principal = { kind: 'member', accountId: owner.id, accountPins: [owner.id], sessionHash: randomUUID() };
  seed.replaceSession(null, principal.sessionHash, owner.id, Date.now(), Date.now() + 60_000);
  const note = { ...rectangle({ x: 0 }), type: 'sticky' };
  const shape = rectangle({ x: 250 });
  const board = seed.importBoard(owner.id, 'Atelier partagé', [shape, note]);
  seed.close();
  await migrateFacilitatorLockV3(database.path, join(dirname(database.path), 'before.sqlite'), attestation);
  const store = createStore(database.path, undefined, undefined, undefined, flags);
  try {
    const snapshot = () => store.snapshot(board.id, owner.id);
    const before = snapshot();
    const selection = { draftScope: before.draftScope, observedRevision: before.revision, objectIds: [shape.id, note.id] };
    const send = input => store.facilitatorLockBatch(board.id, owner.id, input, principal, false, true);
    const confirm = { ...selection, version: send(selection).preview.version, requestId: randomUUID(), mode: 'facilitator' };
    const link = store.visitorLinks.create(board.id, owner.id, 3_600_000, null, 'contribute');
    const { token } = store.visitorLinks.redeem(link.token, null);
    const sessionHash = visitorSessionHash({ headers: { cookie: '__Host-monapp_visitor=' + token } });
    const linkId = link.link.id;
    const [{ scope }] = store.visitorLinks.liveStates([{ sessionHash, linkId }]);
    const target = store.visitorLinks.snapshot(sessionHash, null, linkId).contribution.notes.find(item => item.id === note.id);
    const move = { id: randomUUID(), kind: 'update', objectId: note.id, expectedCreatedRevision: target.createdRevision,
      expected: { x: 0, y: 0 }, patch: { x: 160, y: 0 } };
    store.visitorLinks.writeNote(sessionHash, linkId, visitorNoteOperation(move), scope);
    store.visitorLinks.writeNote(sessionHash, linkId, visitorNoteOperation({ id: randomUUID(), kind: 'undo', targetOperationId: move.id }), scope);
    assert.deepEqual(snapshot().objects, before.objects);
    assert.throws(() => send(confirm), { code: 'facilitator_lock_changed' });
    const latest = snapshot();
    assert.equal(latest.objects.find(item => item.id === shape.id).locked, undefined);
    assert.equal(latest.objects.find(item => item.id === note.id).locked, undefined);
  } finally { store.close(); }
});

test('V3 pose checks SSO again before the commit and before receipt recovery, for both individual and mixed locks', async t => {
  const database = await temporaryDatabase();
  t.after(() => database.close());
  const created = Math.floor(Date.now() / 1000) * 1000;
  const expires = created + 600_000;
  const initialHash = '1'.repeat(64);
  const sessionHash = '2'.repeat(64);
  const issuer = 'https://identity.example.test/oidc';
  const subject = 'fixture-owner';
  const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board' }) };
  const objects = [rectangle({ x: 0 }), rectangle({ x: 220 }), { ...rectangle({ x: -220 }), type: 'sticky' }];
  let owner, board, organization;
  const seed = createStore(database.path);
  try {
    owner = seed.createUser('Animation', 'owner@example.test', 'fixture-unused');
    organization = seed.organizations.create(owner.id, 'Organisation de recette');
    const space = seed.organizations.createSpace(organization.id, owner.id, 'Espace de recette');
    board = seed.importBoard(owner.id, 'Atelier V3', objects, { placement: { organizationId: organization.id, spaceId: space.id }, auditType: 'board.created' });
    seed.replaceSession(null, initialHash, owner.id, created, expires, 'password');
  } finally { seed.close(); }
  {
    using db = new DatabaseSync(database.path);
    db.exec(organizationSsoPolicySchema);
    db.prepare(`INSERT INTO organization_sso_policies
      (organization_id,enforced,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds) VALUES (?,1,?,?,?,120)`)
      .run(organization.id, issuer, profile.fingerprint, created / 1000);
    db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
      .run(issuer, subject, owner.id, new Date(created).toISOString());
  }
  await migrateFacilitatorLockV3(database.path, join(dirname(database.path), 'before.sqlite'), attestation);
  let now = created;
  let duringWrite = false;
  const store = createStore(database.path, undefined, undefined, undefined, {
    organizationSsoProfile: profile, organizationSsoRuntime: true,
    organizationSsoNow() {
      const time = now;
      if (duringWrite) now = created + 121_000;
      return time;
    },
  });
  try {
    assert.ok(store.replaceVerifiedOidcSession(initialHash, sessionHash, owner.id, created, expires, {
      issuer, authTime: created / 1000, verifiedAt: created, profileFingerprint: profile.fingerprint,
      subjectFingerprint: organizationSsoSubjectFingerprint(issuer, subject),
    }));
    const principal = { kind: 'member', accountId: owner.id, sessionHash, accountPins: [owner.id] };
    const snapshot = () => store.liveAdmission(board.id, principal).snapshot;
    const before = snapshot();
    const options = { placementV3: true };
    const state = store.facilitatorLock(board.id, owner.id, objects[0].id, principal, undefined, [before.draftScope], options);
    const individual = { operationId: randomUUID(), draftScope: before.draftScope, mode: 'facilitator', expectedGeneration: state.generation, expectedToken: null };
    const place = () => store.facilitatorLock(board.id, owner.id, objects[0].id, principal, individual, undefined, options);
    const batch = { draftScope: before.draftScope, observedRevision: before.revision, objectIds: [objects[1].id, objects[2].id] };
    const send = input => store.facilitatorLockBatch(board.id, owner.id, input, principal, false, true);
    const command = { ...batch, version: send(batch).preview.version, mode: 'facilitator', requestId: randomUUID() };
    for (const apply of [place, () => send(command)]) {
      duringWrite = true;
      assert.throws(apply, { code: 'organization_sso_required' });
      duringWrite = false;
      now = created;
      assert.equal(snapshot().revision, before.revision);
      assert.deepEqual(snapshot().objects, before.objects);
    }
    const placed = place();
    assert.deepEqual(place(), { revision: placed.revision });
    const confirmed = send(command);
    assert.equal(confirmed.commits.length, 2);
    assert.deepEqual(send(command), { receipt: confirmed.receipt });
    now = created + 121_000;
    assert.throws(place, { code: 'organization_sso_required' });
    assert.throws(() => send(command), { code: 'organization_sso_required' });
  } finally { store.close(); }
});
