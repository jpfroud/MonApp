import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { connectBoard, startServer, temporaryDatabase } from './support.mjs';

const address = () => `${randomUUID()}@example.test`;
const digest = value => createHash('sha256').update(value).digest('hex');
const boardPath = board => `/api/boards/${board.id}`;
const spacePath = space => `/api/spaces/${space.id}`;
const movePath = board => `${boardPath(board)}/space-move`;

function seed(path) {
  let store = createStore(path);
  try {
    const person = name => store.createUser(name, address(), 'unused-fixture');
    const owner = person('Propriétaire du tableau');
    const foreignOwner = person('Propriétaire externe');
    const organization = store.organizations.create(owner.id, 'Organisation de recette');
    const foreignOrg = store.organizations.create(foreignOwner.id, 'Organisation externe');
    const foreignSpace = store.organizations.createSpace(foreignOrg.id, foreignOwner.id, 'Espace externe');
    const source = store.organizations.createSpace(organization.id, owner.id, 'Espace de départ');
    const destination = store.organizations.createSpace(organization.id, owner.id, 'Espace de destination');
    const directoryScope = { id: randomUUID(), organizationId: organization.id, oidcIssuer: null };
    store.close();
    store = null;
    store = createStore(path, undefined, undefined, undefined, { directoryScope });

    function member(name) {
      const user = person(name);
      const invite = digest(randomBytes(32));
      store.organizations.createInvite(organization.id, owner.id, invite, Date.now() + 60_000);
      store.organizations.redeemInvite(invite, user.id);
      return user;
    }
    function managed(displayName) {
      const email = address();
      const { id } = store.scimDirectory.create(directoryScope, { userName: email, displayName, externalId: null, active: true });
      return { id, email };
    }
    const retained = member('Éditeur direct');
    const firstEntrant = member('Premier lecteur de destination');
    const secondEntrant = member('Second lecteur de destination');
    const lost = managed('Éditeur du départ');
    const alsoLost = managed('Autre éditeur du départ');
    const demoted = managed('Éditeur du départ et lecteur du tableau');
    const promoted = managed('Lecteur du tableau et éditeur de destination');
    const group = (displayName, members) => store.scimGroups.create(directoryScope, { displayName, members: members.map(user => user.id) });
    const departingGroup = group('Éditeurs de départ', [lost, alsoLost, demoted]);
    const arrivingGroup = group('Éditeurs de destination', [promoted]);
    const attachedGroup = group('Lecteurs du tableau', [demoted]);
    store.changeSpaceGroupGrant(source.id, owner.id, departingGroup.id, 'editor', null);
    store.changeSpaceGroupGrant(destination.id, owner.id, arrivingGroup.id, 'editor', null);
    store.organizations.changeSpaceMember(destination.id, owner.id, firstEntrant.id, 'viewer');
    const board = store.createBoard(owner.id, 'Tableau à déplacer', source.id);
    const ownedByEditor = store.createBoard(lost.id, 'Tableau de l’éditeur', source.id);
    store.organizations.changeSpaceMember(destination.id, owner.id, lost.id, 'viewer');
    store.changeGroupGrant(board.id, owner.id, attachedGroup.id, 'viewer', null);
    store.grant(board.id, owner.id, retained.email, 'editor');
    store.grant(board.id, owner.id, promoted.email, 'viewer');

    for (const actor of [owner, foreignOwner, retained, firstEntrant, secondEntrant, lost, alsoLost, demoted, promoted]) {
      const token = randomBytes(32).toString('base64url');
      const now = Date.now();
      store.replaceSession(null, digest(token), actor.id, now, now + 3_600_000);
      actor.cookie = `canevif_session=${token}`;
    }
    return { owner, foreignOwner, organization, foreignSpace, source, destination, board, ownedByEditor,
      retained, firstEntrant, secondEntrant, lost, alsoLost, demoted, promoted };
  } finally { store?.close(); }
}

async function socketBarrier(live) {
  const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
  live.socket.ping();
  await pong;
}

function withDatabase(path, action) {
  const db = new DatabaseSync(path, { timeout: 1000 });
  try { action(db); } finally { db.close(); }
}

test('moving an organization board commits a fresh access plan atomically and preserves its durable scene', { timeout: 35_000 }, async t => {
  const database = await temporaryDatabase();
  const sockets = [];
  let app;
  const start = () => startServer(database.path, { secureCookies: false, staticDir: null });
  async function stop() {
    try { await Promise.all(sockets.splice(0).map(live => live.close())); }
    finally { await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });

  const { owner, foreignOwner, organization, foreignSpace, source, destination, board, ownedByEditor,
    retained, firstEntrant, secondEntrant, lost, alsoLost, demoted, promoted } = seed(database.path);
  app = await start();

  async function call(user, path, { method = 'GET', body, status = 200, pin = user.id, code } = {}) {
    const response = await fetch(app.url + path, {
      method, signal: AbortSignal.timeout(5_000),
      headers: { Cookie: user.cookie, ...(pin && { 'X-Canevif-Account': pin }),
        ...(method !== 'GET' && { Origin: app.url }), ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const result = await response.json();
    assert.equal(response.status, status, `${method} ${path}: ${result.code ?? ''}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (code) assert.equal(result.code, code);
    return result;
  }
  async function observe(user, role) {
    const live = connectBoard(app.url, board.id, user.cookie);
    sockets.push(live);
    const events = [];
    const breakoutStates = [];
    live.socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      events.push(message.type);
      if (message.type === 'breakout-state') breakoutStates.push(message.session);
    });
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    assert.equal(snapshot.board.role, role);
    return { live, events, breakoutStates, scope: snapshot.draftScope };
  }

  const [ownerTab, retainedTab, lostTab, alsoLostTab, demotedTab, promotedTab] = await Promise.all([
    observe(owner, 'owner'), observe(retained, 'editor'), observe(lost, 'editor'), observe(alsoLost, 'editor'),
    observe(demoted, 'editor'), observe(promoted, 'viewer'),
  ]);
  const draftScope = ownerTab.scope;
  for (const tab of [ownerTab, retainedTab, lostTab, alsoLostTab, demotedTab]) assert.ok(tab.scope);
  assert.equal(promotedTab.scope, undefined);

  async function place(object) {
    const op = { id: randomUUID(), kind: 'create', object };
    ownerTab.live.send({ type: 'op', op, draftScope });
    const created = await ownerTab.live.next(event => event.op?.id === op.id || event.opId === op.id);
    assert.equal(created.type, 'op', created.code);
    return created.revision;
  }
  await place({ id: randomUUID(), type: 'sticky', x: 40, y: 60, w: 180, h: 100, text: 'Contenu conservé après déplacement' });
  const rooms = [
    { frameId: randomUUID(), name: 'Piste interne azur' },
    { frameId: randomUUID(), name: 'Piste interne ocre' },
  ];
  let sceneRevision;
  for (const [index, { frameId }] of rooms.entries()) {
    sceneRevision = await place({ id: frameId, type: 'frame', x: index * 840, y: 200, w: 700, h: 400, text: `Zone ${index + 1}` });
  }

  const path = boardPath(board);
  const org = `/api/organizations/${organization.id}`;
  const levels = [
    { id: 'normal', name: 'Interne', color: 'teal', description: '', guidelineUrl: null },
    { id: 'preserved', name: 'Restreint', color: 'red', description: '', guidelineUrl: null },
  ];
  const { state: draft } = await call(owner, `${org}/classification`, { method: 'PUT',
    body: { expectedVersion: 0, catalog: { labels: levels, defaultId: 'normal' } } });
  const { state: published } = await call(owner, `${org}/classification/publish`, { method: 'POST', body: { expectedVersion: draft.version } });
  const { classification } = await call(owner, `${path}/classification`, { method: 'PUT', body: {
    expectedVersion: 0, catalogVersion: published.publishedVersion, labelId: 'preserved', draftScope,
  } });
  const milestones = [{ id: randomUUID(), date: '2028-02-29', title: 'Passage de recette', color: 'teal' }];
  const timeline = await call(owner, `${path}/timeline-milestones`, { method: 'PUT', body: { expectedVersion: 0, milestones, draftScope } });
  assert.deepEqual(timeline.milestones, milestones);
  const { token: invitation } = await call(owner, `${path}/invite`, { method: 'POST', status: 201, body: { role: 'viewer' } });
  const before = await call(owner, path);
  assert.equal(before.revision, sceneRevision);
  assert.equal(before.board.spaceId, source.id);

  const moving = movePath(board);
  const target = { destinationSpaceId: destination.id, draftScope };
  const preview = async body => (await call(owner, `${moving}/preview`, { method: 'POST', body })).preview;
  const confirm = (body, status = 200, code) => call(owner, moving, { method: 'POST', body, status, code });
  const destinations = await call(owner, moving);
  assert.deepEqual(destinations, { source: { id: source.id, name: source.name },
    destinations: [{ id: destination.id, name: destination.name }] });
  await call(owner, moving, { pin: null, status: 403, code: 'board_space_move_account_changed' });
  await call(owner, moving, { pin: retained.id, status: 403, code: 'board_space_move_account_changed' });
  await call(retained, moving, { status: 403, code: 'forbidden' });
  await call(promoted, moving, { status: 403, code: 'forbidden' });
  await call(foreignOwner, moving, { status: 404 });
  await call(owner, `${moving}/preview`, { method: 'POST', body: { ...target, draftScope: retainedTab.scope },
    status: 403, code: 'write_scope_changed' });
  await call(owner, `${moving}/preview`, { method: 'POST', body: { ...target, destinationSpaceId: foreignSpace.id },
    status: 404, code: 'space_not_found' });
  const { draftScope: otherScope } = await call(lost, boardPath(ownedByEditor));
  assert.deepEqual((await call(lost, movePath(ownedByEditor))).destinations, []);
  await call(lost, `${movePath(ownedByEditor)}/preview`, { method: 'POST', body: { ...target, draftScope: otherScope },
    status: 403, code: 'forbidden' });

  // The departing editor also has a destination viewer role for the permission check on their own board.
  await call(owner, `${spacePath(destination)}/members/${lost.id}`, { method: 'DELETE' });
  const prior = await preview(target);
  assert.equal(prior.canMove, true);
  assert.equal(prior.invitationsToExpire, 1);
  assert.equal(prior.classification.effective.id, 'preserved');
  assert.equal(prior.classification.manual.id, 'preserved');
  assert.deepEqual(prior.access, { gained: 1, lost: 2, promoted: 1, demoted: 1, unchanged: 1 });
  await call(owner, `${spacePath(destination)}/members/${firstEntrant.id}`, { method: 'DELETE' });
  await call(owner, `${spacePath(destination)}/members/${secondEntrant.id}`, { method: 'PUT', body: { role: 'viewer' } });
  const fresh = await preview(target);
  assert.deepEqual(fresh.access, prior.access);
  await confirm({ ...target, previewToken: prior.token }, 409, 'board_space_move_changed');
  const accepted = { ...target, previewToken: fresh.token };

  withDatabase(database.path, db => db.exec(`CREATE TRIGGER reject_fixture_move_audit BEFORE INSERT ON organization_board_move_audit
    BEGIN SELECT RAISE(ABORT, 'Synthetic audit transaction failure'); END;`));
  try { await confirm(accepted, 500, 'internal_error'); }
  finally { withDatabase(database.path, db => db.exec('DROP TRIGGER reject_fixture_move_audit')); }
  const audit = async () => (await call(owner, `${org}/audit?type=board.moved&affected=${board.id}`)).events;
  assert.deepEqual(await audit(), []);
  assert.deepEqual(await call(owner, path), before);
  assert.equal((await call(lost, path)).draftScope, lostTab.scope);
  assert.equal((await call(alsoLost, path)).draftScope, alsoLostTab.scope);
  assert.equal((await call(demoted, path)).draftScope, demotedTab.scope);
  assert.equal((await preview(target)).invitationsToExpire, 1);
  await call(secondEntrant, path, { status: 404 });
  await socketBarrier(ownerTab.live);
  assert.equal(ownerTab.events.includes('board-space-changed'), false);

  const assignments = [lost, alsoLost, demoted, retained].map(({ id: userId }, index) => ({ userId, frameId: rooms[index < 2 ? 0 : 1].frameId }));
  ownerTab.live.send({ type: 'breakout-start', draftScope, rooms, assignments });
  const isActiveBreakout = event => event.type === 'breakout-state' && event.session !== null;
  const { session: activeBreakout } = await ownerTab.live.next(isActiveBreakout);
  const affectedTabs = [lostTab, alsoLostTab, demotedTab];
  await Promise.all([...affectedTabs, retainedTab].map(async tab => {
    const { session } = await tab.live.next(isActiveBreakout);
    assert.equal(session.id, activeBreakout.id);
    assert.deepEqual(session.rooms, rooms.map(room => ({ ...room, count: 2 })));
  }));
  const offsets = affectedTabs.map(tab => tab.breakoutStates.length);
  const disconnected = Promise.all([lostTab, alsoLostTab].map(tab => once(tab.live.socket, 'close', { signal: AbortSignal.timeout(4_000) })));
  const moved = await confirm(accepted);
  assert.equal(moved.changed, true);
  assert.equal(moved.board.id, board.id);
  assert.equal(moved.board.spaceId, destination.id);
  assert.equal(moved.board.organizationId, organization.id);
  const closed = await disconnected;
  assert.deepEqual(closed.map(([code]) => code), [1008, 1008]);
  await demotedTab.live.next(event => event.type === 'breakout-state' && event.session === null);
  await socketBarrier(demotedTab.live);
  for (const [index, tab] of affectedTabs.entries()) {
    const transition = tab.breakoutStates.slice(offsets[index]);
    assert.equal(transition.some(session => session !== null), false, 'A breakout projection was sent after the move began');
    if (tab === demotedTab) assert.deepEqual(transition, [null]);
  }
  const { session: retainedBreakout } = await retainedTab.live.next(event => isActiveBreakout(event) && event.session.rooms[0].count === 0);
  assert.equal(retainedBreakout.id, activeBreakout.id);
  assert.deepEqual(retainedBreakout.rooms, rooms.map((room, index) => ({ ...room, count: index })));
  await call(lost, path, { status: 404 });
  await call(alsoLost, path, { status: 404 });
  await call(firstEntrant, path, { status: 404 });
  assert.equal((await call(secondEntrant, path)).board.role, 'viewer');
  await call(firstEntrant, '/api/invites/redeem', { method: 'POST', status: 404, body: { token: invitation }, code: 'invite_unavailable' });

  const { members: memberList } = await call(owner, path);
  const memberByAccount = id => memberList.find(member => member.userId === id);
  assert.equal(memberByAccount(retained.id).directRole, 'editor');
  assert.equal(memberByAccount(demoted.id).groupRole, 'viewer');
  assert.equal(memberByAccount(demoted.id).inheritedRole, null);
  assert.equal(memberByAccount(promoted.id).directRole, 'viewer');
  assert.equal(memberByAccount(promoted.id).inheritedRole, 'editor');

  for (const [tab, user, role] of [[ownerTab, owner, 'owner'], [retainedTab, retained, 'editor'],
    [demotedTab, demoted, 'viewer'], [promotedTab, promoted, 'editor']]) {
    const event = await tab.live.next(message => message.type === 'board-space-changed');
    assert.deepEqual(event, { type: 'board-space-changed', spaceId: destination.id, organizationId: organization.id });
    const current = await call(user, path);
    assert.equal(current.board.role, role);
    assert.deepEqual(current.objects, before.objects);
    assert.equal(current.revision, before.revision);
    assert.equal(tab.events.filter(type => type === 'snapshot').length, 1);
    if (tab === demotedTab || tab === promotedTab) {
      const members = await tab.live.next(message => message.type === 'members' && message.members.some(member => member.userId === user.id && member.role === role));
      assert.equal(members.draftScope, current.draftScope);
      if (tab === demotedTab) assert.equal(current.draftScope, undefined);
      else assert.ok(current.draftScope);
    } else assert.equal(current.draftScope, tab.scope);
  }
  assert.deepEqual((await call(owner, `${path}/classification`)).classification, classification);
  assert.deepEqual(await call(secondEntrant, `${path}/timeline-milestones`), timeline);
  assert.deepEqual(await confirm(accepted), { board: moved.board, changed: false });
  await socketBarrier(ownerTab.live);
  assert.equal(ownerTab.events.filter(type => type === 'board-space-changed').length, 1);
  const entries = await audit();
  assert.equal(entries.length, 1);
  const [entry] = entries;
  assert.equal(entry.actorId, owner.id);
  assert.equal(entry.boardId, board.id);
  assert.equal(entry.spaceId, destination.id);
  assert.deepEqual(entry.placement, { previousSpaceId: source.id, spaceId: destination.id });

  await stop();
  app = await start();
  assert.deepEqual(await confirm(accepted), { board: moved.board, changed: false });
  const after = await call(owner, path);
  assert.equal(after.board.spaceId, destination.id);
  assert.equal(after.revision, before.revision);
  assert.equal(after.draftScope, draftScope);
  assert.deepEqual(after.objects, before.objects);
  assert.deepEqual((await call(owner, `${path}/classification`)).classification, classification);
  assert.deepEqual(await call(owner, `${path}/timeline-milestones`), timeline);
  assert.deepEqual(await audit(), [entry]);
  await call(lost, path, { status: 404 });
  await call(alsoLost, path, { status: 404 });
});
