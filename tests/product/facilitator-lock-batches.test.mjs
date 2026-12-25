import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';
import { createStore } from '../../server/store.mjs';
import { visitorSessionHash } from '../../server/visitor-links.mjs';
import { visitorNoteOperation } from '../../server/visitor-note-operations.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const endpoint = '/object-lock?facilitator=1';
const capability = ['facilitatorLockBatches', '1'];
const object = (type, fields) => ({ id: randomUUID(), type, text: 'Atelier', x: 0, y: 0, w: 140, h: 110, ...fields });
const confirm = (selection, version, mode = 'facilitator') => ({ ...selection, version, mode, requestId: randomUUID() });

async function fixture(t, extra = []) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  const sockets = [];
  async function stop() {
    await Promise.all(sockets.splice(0).map(socket => socket.close()));
    await app.close();
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const owner = await account(app.url, 'Propriétaire');
  const [note, text, ellipse, ordinary] = [object('sticky'), object('text'), object('ellipse'), object('sticky', { locked: true })];
  const imported = await request(app.url, '/api/boards/import', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Protection des consignes', objects: [note, text, ellipse, ordinary, ...extra] },
  });
  assert.equal(imported.status, 201, imported.data.code);
  const boardId = imported.data.board.id;
  const call = (path, method, body, actor = owner, headers = { 'X-Canevif-Account': actor.id }) =>
    request(app.url, '/api/boards/' + boardId + path, { cookie: actor.cookie, method, body, headers });
  const scene = async () => (await call('')).data;
  const state = async target => (await call('/object-lock/' + target.id)).data;
  async function connect(actor, query) {
    const live = connectBoard(app.url, boardId, actor.cookie, query);
    sockets.push(live);
    await live.open;
    return { ...live, snapshot: await live.next(frame => frame.type === 'snapshot') };
  }
  const live = await connect(owner, [['account', owner.id], capability]);
  const { draftScope } = live.snapshot;
  async function write(op) {
    live.send({ type: 'op', draftScope, op });
    const frame = await live.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(frame.type, 'op', frame.code);
    return frame.revision;
  }
  const patch = (target, fields) => write({ kind: 'update', id: randomUUID(), objectId: target.id, patch: fields });
  const selection = async (objects = [note, ordinary, text, ellipse]) =>
    ({ draftScope, observedRevision: (await scene()).revision, objectIds: objects.map(target => target.id) });
  const preview = (input, actor, headers) => call(endpoint, 'POST', input, actor, headers);
  const apply = (input, actor, headers) => call(endpoint, 'PUT', input, actor, headers);
  async function read(input) {
    const result = await preview(input);
    assert.equal(result.status, 200, result.data.code);
    return result.data.preview;
  }
  return { owner, live, note, text, ellipse, ordinary, call, scene, state, connect, patch, write, selection, preview, apply, read,
    member: name => account(app.url, name), async restart() { await stop(); app = await startServer(database.path); } };
}

test('negotiated mixed facilitator locks preserve ordinary locks, publish only changes and replay the exact receipt', async t => {
  const f = await fixture(t);
  assert.equal(f.live.snapshot.facilitatorLockBatches, true);
  const legacy = await f.connect(f.owner, []);
  for (const query of [[capability], [['account', f.owner.id], capability, capability]]) {
    assert.equal((await f.connect(f.owner, query)).snapshot.facilitatorLockBatches, undefined);
  }
  assert.equal(legacy.snapshot.facilitatorLockBatches, undefined);
  const state = await f.state(f.ellipse);
  const input = await f.selection();
  const placed = await f.call('/object-lock/' + f.ellipse.id, 'PUT', { operationId: randomUUID(), draftScope: input.draftScope,
    expectedGeneration: state.generation, expectedToken: null, mode: 'facilitator' });
  assert.equal(placed.status, 200);
  const protectedEllipse = await f.state(f.ellipse);
  const current = await f.selection();
  const before = await f.scene();
  const preview = await f.read(current);
  assert.match(preview.version, /^[0-9a-f]{64}$/u);
  assert.deepEqual(preview, { open: 2, ordinary: 1, facilitator: 1, version: preview.version });
  assert.deepEqual(await f.scene(), before);
  const command = confirm(current, preview.version);
  const pair = await Promise.all([f.apply(command), f.apply(command)]);
  assert.deepEqual(pair.map(response => response.status).sort(), [200, 201]);
  const firstRevision = current.observedRevision + 1;
  const receipt = { requestId: command.requestId, changed: 2, firstRevision, lastRevision: firstRevision + 1 };
  for (const response of pair) assert.deepEqual(response.data, { receipt });
  for (const [index, target] of [f.note, f.text].entries()) {
    const { op } = await legacy.next(frame => frame.type === 'op' && frame.revision === firstRevision + index);
    assert.deepEqual(op, { id: index === 0 ? command.requestId : op.id, objectId: target.id, kind: 'update', patch: { locked: true } });
  }
  assert.deepEqual(await f.state(f.ellipse), protectedEllipse);
  assert.equal((await f.state(f.ordinary)).mode, 'ordinary');
  assert.equal((await f.scene()).revision, receipt.lastRevision);
  for (const altered of [{ mode: 'open' }, { objectIds: current.objectIds.toReversed() }, { observedRevision: 0 }, { version: '0'.repeat(64) }]) {
    assert.equal((await f.apply({ ...command, ...altered })).data.code, 'operation_id_conflict');
  }
  const release = await f.selection();
  const allHeld = await f.read(release);
  assert.deepEqual(allHeld, { open: 0, ordinary: 1, facilitator: 3, version: allHeld.version });
  assert.equal((await f.apply(confirm(release, allHeld.version))).status, 409);
  const inverse = confirm(release, allHeld.version, 'open');
  assert.equal((await f.apply(inverse)).data.receipt.changed, 3);
  const after = await f.scene();
  assert.deepEqual(after.objects, before.objects.map(item => ({ ...item, locked: item.id === f.ordinary.id })));
  await f.restart();
  assert.deepEqual((await f.apply(command)).data, { receipt });
  assert.equal((await f.apply(inverse)).status, 200);
  assert.deepEqual(await f.scene(), after);
});

test('facilitator batch reads, changes and replays require the pinned current owner and live edit context', async t => {
  const frames = ['Zone A', 'Zone B'].map((text, i) => object('frame', { text, w: 640, h: 480, x: i * 800 }));
  const f = await fixture(t, frames);
  const editor = await f.member('Édition');
  const reader = await f.member('Lecture');
  for (const [actor, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await f.call('/share', 'POST', { email: actor.email, role })).status, 200);
  }
  const peer = await f.connect(editor, []);
  const input = await f.selection();
  const command = confirm(input, (await f.read(input)).version);
  const { draftScope } = input;
  const before = await f.scene();
  for (const [send, body] of [[f.preview, input], [f.apply, command]]) {
    assert.equal((await send({ ...body, draftScope: peer.snapshot.draftScope }, editor)).status, 403);
    assert.equal((await send(body, reader)).status, 403);
    assert.equal((await send(body, f.owner, {})).data.code, 'facilitator_lock_account_changed');
    assert.equal((await send(body, f.owner, { 'X-Canevif-Account': editor.id })).status, 403);
    assert.equal((await send({ ...body, draftScope: randomUUID() })).data.code, 'write_scope_changed');
  }
  f.live.send({ type: 'shared-presentation-start', draftScope });
  const { presentation } = await peer.next(message => message.type === 'shared-presentation' && message.presentation);
  assert.equal((await f.preview(input)).data.code, 'sticky_lock_workshop');
  assert.equal((await f.apply(command)).data.code, 'sticky_lock_workshop');
  f.live.send({ type: 'shared-presentation-stop', draftScope, id: presentation.id });
  await peer.next(message => message.type === 'shared-presentation' && !message.presentation);
  const rooms = frames.map(({ id, text }) => ({ frameId: id, name: text }));
  f.live.send({ type: 'breakout-start', draftScope, rooms, assignments: [] });
  const { session } = await f.live.next(message => message.type === 'breakout-state' && message.session);
  assert.equal((await f.preview(input)).data.code, 'sticky_lock_workshop');
  assert.equal((await f.apply(command)).data.code, 'sticky_lock_workshop');
  f.live.send({ type: 'breakout-stop', draftScope, id: session.id });
  await f.live.next(message => message.type === 'breakout-state' && !message.session);
  const round = await f.call('/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  assert.equal((await f.preview(input)).data.code, 'sticky_lock_workshop');
  assert.equal((await f.apply(command)).data.code, 'sticky_lock_workshop');
  assert.equal((await f.call('/private-workshop', 'POST', { action: 'close', roundId: round.data.round.id })).status, 200);
  assert.equal((await f.scene()).revision, before.revision);
  assert.equal((await f.apply(command)).status, 201);
  assert.equal((await f.call('/ownership', 'POST', { userId: editor.id })).status, 200);
  assert.equal((await f.apply(command)).status, 403);
  assert.equal((await f.apply(command, editor)).status, 403);
  const newOwner = await f.connect(editor, []);
  assert.equal((await f.apply({ ...command, draftScope: newOwner.snapshot.draftScope }, editor)).status, 409);
});

test('facilitator batches require a complete ordered selection of 2 to 32 eligible targets, with no silent truncation', async t => {
  const eligible = Array.from({ length: 32 }, () => object('sticky'));
  const frame = object('frame', { w: 600, h: 480 });
  const others = [object('rect', { frameParentId: frame.id, x: 60, y: 90 }), frame, object('text', { frameParentId: frame.id, x: 50, y: 80 }),
    object('ellipse', { groupId: 'exemple' }), object('sticky', { opacity: 0 }), object('text', { x: 1500 })];
  const f = await fixture(t, [...eligible, ...others]);
  const input = await f.selection(eligible);
  const old = await f.read(input);
  const bounds = { width: 1200, height: 900 };
  assert.equal((await f.call('/appearance/canvas-bounds', 'PATCH', { draftScope: input.draftScope, expectedVersion: 0, bounds })).status, 200);
  const before = await f.scene();
  const current = await f.read(input);
  assert.notEqual(current.version, old.version);
  assert.equal(current.open, 32);
  const command = confirm(input, current.version);
  for (const change of [{ observedRevision: -1 }, { extra: 'unexpected' }, { objectIds: [f.note.id] },
    { objectIds: [...input.objectIds, f.text.id] }, { objectIds: [f.note.id, f.note.id] }, { objectIds: [f.note.id, ''] }]) {
    assert.equal((await f.preview({ ...input, ...change })).status, 400);
    assert.equal((await f.apply({ ...command, ...change })).status, 400);
  }
  for (const change of [{ requestId: '' }, { mode: 'ordinary' }, { version: null }, { version: 'x'.repeat(64) }]) {
    assert.equal((await f.apply({ ...command, ...change })).status, 400);
  }
  for (const other of [...others.filter(target => target !== frame), { id: randomUUID() }]) {
    const invalid = await f.selection([f.note, other]);
    assert.ok([404, 409].includes((await f.preview(invalid)).status));
    assert.ok([404, 409].includes((await f.apply(confirm(invalid, current.version))).status));
  }
  assert.equal((await f.apply({ ...command, version: old.version })).status, 409);
  assert.equal((await f.apply({ ...command, objectIds: input.objectIds.toReversed() })).status, 409);
  assert.equal((await f.apply({ ...command, observedRevision: before.revision + 1 })).status, 409);
  assert.equal((await f.apply({ ...command, mode: 'open' })).status, 409);
  assert.deepEqual(await f.scene(), before);
  const result = await f.apply(command);
  assert.equal(result.status, 201);
  assert.equal(result.data.receipt.changed, 32);
  assert.equal((await f.scene()).revision, before.revision + 32);
});

test('an intervening and reverted member change, replacement or new lock token invalidates the entire facilitator batch', async t => {
  const other = object('sticky');
  const f = await fixture(t, [other]);
  async function staleAfter(change) {
    const input = await f.selection();
    const command = confirm(input, (await f.read(input)).version);
    await change();
    const before = await f.scene();
    assert.equal((await f.preview(input)).data.code, 'facilitator_lock_changed');
    assert.equal((await f.apply(command)).data.code, 'facilitator_lock_changed');
    assert.deepEqual(await f.scene(), before);
  }
  await staleAfter(async () => {
    await f.patch(f.text, { x: 100 });
    await f.patch(f.text, { x: 0 });
  });
  await staleAfter(async () => {
    await f.patch(f.ordinary, { locked: false });
    await f.patch(f.ordinary, { locked: true });
  });
  const input = await f.selection();
  const { draftScope } = input;
  await staleAfter(async () => {
    const revision = await f.write({ id: randomUUID(), kind: 'delete', objectId: f.note.id });
    assert.equal((await f.call('/history/' + revision, 'POST', { draftScope, operationId: randomUUID() })).status, 200);
  });
  async function changeLock(mode) {
    const { generation, token } = await f.state(f.ellipse);
    const change = { draftScope, expectedGeneration: generation, expectedToken: token, mode, operationId: randomUUID() };
    assert.equal((await f.call('/object-lock/' + f.ellipse.id, 'PUT', change)).status, 200);
  }
  await changeLock('facilitator');
  await staleAfter(async () => {
    await changeLock('open');
    await changeLock('facilitator');
  });
  const fresh = await f.selection();
  const command = confirm(fresh, (await f.read(fresh)).version);
  await f.patch(other, { x: 100 });
  assert.equal((await f.apply(command)).status, 201);
});

test('an undone visitor edit invalidates the preview and a failed second claim rolls back all writes and the receipt', async t => {
  const database = await temporaryDatabase();
  const store = createStore(database.path, undefined, undefined, undefined, { visitorLinksEnabled: true, visitorContributionEnabled: true });
  t.after(async () => { try { store.close(); } finally { await database.close(); } });
  const owner = store.createUser('Animation', 'owner@example.test', 'fixture-unused');
  const principal = { kind: 'member', accountId: owner.id, accountPins: [owner.id], sessionHash: randomUUID() };
  store.replaceSession(null, principal.sessionHash, owner.id, Date.now(), Date.now() + 60_000);
  const notes = [object('sticky'), object('sticky')];
  const board = store.importBoard(owner.id, 'Atelier partagé', notes);
  const snapshot = () => store.snapshot(board.id, owner.id);
  const selection = () => ({ draftScope: snapshot().draftScope, observedRevision: snapshot().revision, objectIds: notes.map(note => note.id) });
  const send = (input, actor = principal) => store.facilitatorLockBatch(board.id, owner.id, input, actor, false);
  const stale = selection();
  const command = confirm(stale, send(stale).preview.version);
  const link = store.visitorLinks.create(board.id, owner.id, 3_600_000, null, 'contribute');
  const { token } = store.visitorLinks.redeem(link.token, null);
  const sessionHash = visitorSessionHash({ headers: { cookie: '__Host-canevif_visitor=' + token } });
  const linkId = link.link.id;
  const [{ scope }] = store.visitorLinks.liveStates([{ sessionHash, linkId }]);
  const visitorWrite = input => store.visitorLinks.writeNote(sessionHash, linkId, visitorNoteOperation(input), scope);
  const { id, createdRevision } = store.visitorLinks.snapshot(sessionHash, null, linkId).contribution.notes[1];
  const move = { id: randomUUID(), kind: 'update', objectId: id, expectedCreatedRevision: createdRevision,
    expected: { x: 0, y: 0 }, patch: { x: 160, y: 0 } };
  visitorWrite(move);
  visitorWrite({ id: randomUUID(), kind: 'undo', targetOperationId: move.id });
  assert.deepEqual(snapshot().objects, notes);
  assert.throws(() => send(stale), { code: 'facilitator_lock_changed' });
  assert.throws(() => send(command), { code: 'facilitator_lock_changed' });
  const current = selection();
  const change = confirm(current, send(current).preview.version);
  assert.throws(() => send(change, { ...principal, sessionHash: randomUUID() }), { code: 'unauthorized' });
  const db = new DatabaseSync(database.path);
  try {
    db.exec(`CREATE TRIGGER fail_second_claim BEFORE INSERT ON board_facilitator_locks
      WHEN EXISTS (SELECT 1 FROM board_facilitator_locks)
      BEGIN SELECT RAISE(ABORT, 'synthetic_claim_failure'); END;`);
    assert.throws(() => send(change), /synthetic_claim_failure/u);
    assert.equal(db.prepare('SELECT count(*) AS n FROM board_facilitator_locks').get().n, 0);
    assert.deepEqual(snapshot().objects, notes);
    assert.equal(snapshot().revision, current.observedRevision);
    db.exec('DROP TRIGGER fail_second_claim');
  } finally { db.close(); }
  const result = send(change);
  assert.equal(result.commits.length, 2);
  assert.deepEqual(send(change), { receipt: result.receipt });
});

test('facilitator batch rechecks SSO before commit, preview and receipt recovery', async t => {
  const database = await temporaryDatabase();
  t.after(() => database.close());
  const created = Math.floor(Date.now() / 1000) * 1000;
  const expires = created + 600_000;
  const initialHash = '1'.repeat(64);
  const sessionHash = '2'.repeat(64);
  const issuer = 'https://identity.example.test/oidc';
  const subject = 'fixture-owner';
  const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({
    issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board',
  }) };
  const objects = [object('sticky'), object('ellipse')];
  const seed = createStore(database.path);
  let owner, board, organization;
  try {
    owner = seed.createUser('Animation', 'owner@example.test', 'fixture-unused');
    organization = seed.organizations.create(owner.id, 'Organisation de recette');
    const space = seed.organizations.createSpace(organization.id, owner.id, 'Espace de recette');
    board = seed.importBoard(owner.id, 'Atelier', objects, {
      placement: { organizationId: organization.id, spaceId: space.id }, auditType: 'board.created',
    });
    seed.replaceSession(null, initialHash, owner.id, created, expires, 'password');
  } finally { seed.close(); }
  const db = new DatabaseSync(database.path);
  try {
    db.exec(organizationSsoPolicySchema);
    db.prepare(`INSERT INTO organization_sso_policies
      (organization_id,enforced,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds) VALUES (?,1,?,?,?,120)`)
      .run(organization.id, issuer, profile.fingerprint, created / 1000);
    db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
      .run(issuer, subject, owner.id, new Date(created).toISOString());
  } finally { db.close(); }

  let now = created;
  let expireDuringWrite = false;
  const store = createStore(database.path, undefined, undefined, undefined, {
    organizationSsoProfile: profile, organizationSsoRuntime: true,
    organizationSsoNow() {
      const time = now;
      if (expireDuringWrite) now = created + 121_000;
      return time;
    },
  });
  try {
    assert.ok(store.replaceVerifiedOidcSession(initialHash, sessionHash, owner.id, created, expires, {
      issuer, authTime: created / 1000, verifiedAt: created, profileFingerprint: profile.fingerprint,
      subjectFingerprint: organizationSsoSubjectFingerprint(issuer, subject),
    }));
    const principal = { kind: 'member', accountId: owner.id, sessionHash, accountPins: [owner.id] };
    const read = () => store.liveAdmission(board.id, principal).snapshot;
    const before = read();
    const input = { draftScope: before.draftScope, observedRevision: before.revision, objectIds: objects.map(item => item.id) };
    const send = selection => store.facilitatorLockBatch(board.id, owner.id, selection, principal, false);
    const command = confirm(input, send(input).preview.version);
    expireDuringWrite = true;
    assert.throws(() => send(command), { code: 'organization_sso_required' });
    expireDuringWrite = false;
    now = created;
    assert.deepEqual(read().objects, before.objects);
    assert.equal(read().revision, before.revision);
    assert.equal(send(command).commits.length, 2);
    now = created + 121_000;
    assert.throws(() => send(input), { code: 'organization_sso_required' });
    assert.throws(() => send(command), { code: 'organization_sso_required' });
  } finally { store.close(); }
});
