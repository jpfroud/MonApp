import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const hour = 60 * 60 * 1000;
const boardPath = id => '/api/boards/' + id;
const grantPath = id => boardPath(id) + '/read-grants';
const readPath = id => '/boards/' + id;
const grantInput = { label: 'Tableau de suivi', lifetime: '1h' };
const invalidGrant = { status: 401, code: 'read_grant_invalid' };
const bounds = { x: 10, y: 20, w: 240, h: 120 };

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  let time = Date.now();
  let app;
  t.after(async () => {
    try { await Promise.all(sockets.map(live => live.close())); }
    finally { try { await app?.close(); } finally { await database.close(); } }
  });
  const startApp = () => startServer(database.path, { env: {}, staticDir: null, secureCookies: false, boardReadGrantNow: () => time });
  app = await startApp();
  async function restart(mutate) {
    await Promise.all(sockets.splice(0).map(live => live.close()));
    await app.close();
    if (mutate) {
      const sql = new DatabaseSync(database.path);
      try { mutate(sql); } finally { sql.close(); }
    }
    app = await startApp();
  }
  const [owner, member, outsider] = await Promise.all([
    account(app.url, 'Propriétaire du tableau'), account(app.url, 'Membre du tableau'), account(app.url, 'Compte en dehors du tableau'),
  ]);
  async function call(path, { actor = owner, pin = actor?.id, token, method = 'GET', body, status = 200, code } = {}) {
    const response = await fetch(app.url + path, {
      method, signal: AbortSignal.timeout(5_000),
      headers: { ...(actor && { Cookie: actor.cookie, Origin: app.url }), ...(pin && { 'X-Canevif-Account': pin }),
        ...(token !== undefined && { Authorization: 'Bearer ' + token }), ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    assert.equal(response.status, status, method + ' ' + path + ' ' + (data.code ?? ''));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (code) assert.equal(data.code, code);
    if (status === 401 && path.startsWith('/api/v1/')) {
      assert.equal(response.headers.get('www-authenticate'), 'Bearer realm="Canevif"');
    }
    return data;
  }
  const read = (token, path = '/boards', options) => call('/api/v1' + path, { actor: null, token, ...options });
  const issue = (boardId, options) => call(grantPath(boardId), { method: 'POST', status: 201, body: grantInput, ...options });
  const revoke = (boardId, grantId, options) => call(grantPath(boardId) + '/' + grantId, { method: 'DELETE', ...options });
  const create = async (name, extras = {}) => (await call('/api/boards', { method: 'POST', status: 201, body: { name, ...extras } })).board;
  const share = (boardId, role) => call(boardPath(boardId) + '/share', { method: 'POST', body: { email: member.email, role } });
  async function open(boardId) {
    const live = connectBoard(app.url, boardId, owner.cookie);
    sockets.push(live);
    await live.open;
    const { draftScope } = await live.next(event => event.type === 'snapshot');
    return async operation => {
      const op = { id: randomUUID(), ...operation };
      live.send({ type: 'op', op, draftScope });
      const event = await live.next(event => (event.op?.id ?? event.opId) === op.id);
      assert.equal(event.type, 'op', event.code);
      return event.revision;
    };
  }
  return { database, owner, member, outsider, call, read, issue, revoke, create, share, open, restart,
    now: () => time, advance: delta => { time += delta; } };
}

test('only the pinned owner manages read grants and each lifecycle invalidates the bearer', { timeout: 18_000 }, async t => {
  const f = await fixture(t);
  const board = await f.create('Délégation temporaire');
  const path = boardPath(board.id);
  const management = grantPath(board.id);
  await f.share(board.id, 'editor');
  assert.deepEqual(await f.call(management), { grants: [] });
  await f.call(management, { actor: null, pin: f.owner.id, status: 401, code: 'unauthorized' });
  await f.call(management, { pin: null, status: 403, code: 'read_grant_account_changed' });
  await f.issue(board.id, { pin: f.member.id, status: 403, code: 'read_grant_account_changed' });
  await f.call(management, { actor: f.member, status: 403, code: 'forbidden' });
  await f.issue(board.id, { actor: f.member, status: 403, code: 'forbidden' });
  await f.call(management, { actor: f.outsider, status: 404, code: 'board_not_found' });
  for (const body of [{ ...grantInput, lifetime: '12h' }, { ...grantInput, label: '  ' }, { ...grantInput, scope: '*' }]) {
    await f.issue(board.id, { body, status: 400, code: 'invalid_request' });
  }
  assert.deepEqual(await f.call(management), { grants: [] });

  const short = await f.issue(board.id, { body: { ...grantInput, label: '  Suivi hebdomadaire  ' } });
  assert.match(short.token, /^canevif_read_[a-zA-Z0-9_-]{43}$/u);
  assert.deepEqual(short.grant, { id: short.grant.id, label: 'Suivi hebdomadaire',
    createdAt: new Date(f.now()).toISOString(), expiresAt: new Date(f.now() + hour).toISOString() });
  assert.deepEqual(await f.call(management), { grants: [short.grant] });
  const sql = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const row = sql.prepare('SELECT * FROM board_read_grants WHERE id = ?').get(short.grant.id);
    assert.equal(row.digest, createHash('sha256').update(short.token).digest('hex'));
    assert.equal(Object.values(row).includes(short.token), false);
    assert.match(row.cursor_key, /^[0-9a-f]{64}$/u);
  } finally { sql.close(); }
  await f.revoke(board.id, short.grant.id, { actor: f.member, status: 403, code: 'forbidden' });
  await f.revoke(board.id, short.grant.id, { pin: f.member.id, status: 403, code: 'read_grant_account_changed' });
  await f.call(management, { actor: null, token: short.token, status: 401, code: 'unauthorized' });
  await f.read(undefined, '/boards', { actor: f.owner, ...invalidGrant });
  assert.deepEqual(await f.read(short.token), { boards: [{ id: board.id, name: board.name, revision: 0 }] });
  await f.read(short.token, readPath(board.id), { method: 'PATCH', body: { name: 'Renommage refusé' }, status: 404 });

  f.advance(hour - 1);
  assert.equal((await f.read(short.token, readPath(board.id))).board.name, board.name);
  f.advance(1);
  await f.read(short.token, '/boards', invalidGrant);
  assert.deepEqual(await f.call(management), { grants: [] });
  const explicit = await f.issue(board.id);
  assert.deepEqual(await f.revoke(board.id, explicit.grant.id), { revoked: true });
  assert.deepEqual(await f.revoke(board.id, explicit.grant.id), { revoked: false });
  await f.read(explicit.token, '/boards', invalidGrant);

  const beforeTransfer = await f.issue(board.id);
  await f.call(path + '/ownership', { method: 'POST', body: { userId: f.member.id } });
  await f.read(beforeTransfer.token, readPath(board.id), invalidGrant);
  await f.call(management, { status: 403, code: 'forbidden' });
  assert.deepEqual(await f.call(management, { actor: f.member }), { grants: [] });
  const beforeArchive = await f.issue(board.id, { actor: f.member, body: { ...grantInput, lifetime: '24h' } });
  assert.equal(beforeArchive.grant.expiresAt, new Date(f.now() + 24 * hour).toISOString());
  await f.call(path + '/archive', { actor: f.member, method: 'POST' });
  await f.read(beforeArchive.token, readPath(board.id), invalidGrant);
  await f.call(path + '/restore', { actor: f.member, method: 'POST' });
  assert.deepEqual(await f.call(management, { actor: f.member }), { grants: [] });
  await f.read(beforeArchive.token, '/boards', invalidGrant);
  await f.call('/api/auth/logout', { actor: f.member, method: 'POST' });
  await f.issue(board.id, { actor: f.member, status: 401, code: 'unauthorized' });
});

test('a token reads four hundred times a minute, not at the pace given to a room of guests', { timeout: 18_000 }, async t => {
  const f = await fixture(t);
  const board = await f.create('Suivi');
  const { token } = await f.issue(board.id);
  for (let read = 0; read < 400; read += 40) await Promise.all(Array.from({ length: 40 }, () => f.read(token)));
  await f.read(token, '/boards', { status: 429 });
});

test('delegated item pages keep their creation watermark and expose only portable metadata', { timeout: 18_000 }, async t => {
  const f = await fixture(t);
  const privateLink = 'https://example.test/annexe-privee';
  const privateAlt = 'Description interne de l’image';
  const privateComment = 'Discussion privée du tableau';
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAScARwcAAAAASUVORK5CYII=';
  const task = { id: 'carte-deleguee', type: 'card', ...bounds, text: 'Préparer le lot', cardDescription: 'Vérifier la recette',
    cardStatus: 'doing', cardPriority: 'high', cardEstimate: 5, cardStartDate: '2032-03-18', cardDueDate: '2032-03-19', linkUrl: privateLink };
  const image = { id: 'image-interne', type: 'image', ...bounds, rotation: 15, url: pixel, imageAlt: privateAlt };
  const notes = Array.from({ length: 53 }, (_, index) => ({
    id: 'note-' + (99 - index), type: 'sticky', ...bounds, x: index * 10, text: 'Note ' + index, tags: ['Étiquette privée'],
  }));
  const objects = [task, image, ...notes];
  const details = { name: 'Projet délégué', description: 'Jalons de Mars', status: 'draft' };
  const { board } = await f.call('/api/boards/import', { method: 'POST', status: 201, body: { ...details, objects } });
  await f.share(board.id, 'viewer');
  const submit = await f.open(board.id);
  const revision = await submit({ kind: 'update', objectId: task.id, patch: { cardAssigneeId: f.member.id } });
  await f.call(boardPath(board.id) + '/comments', { method: 'POST', status: 201, body: { text: privateComment } });
  const privateSnapshot = await f.call(boardPath(board.id));
  assert.equal(privateSnapshot.objects.find(item => item.id === task.id).cardAssigneeId, f.member.id);
  assert.equal(privateSnapshot.objects.find(item => item.id === image.id).url, pixel);
  assert.ok(JSON.stringify(privateSnapshot.comments).includes(privateComment));
  const sql = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const rows = sql.prepare('SELECT id, created_revision FROM board_objects WHERE board_id = ? ORDER BY created_revision').all(board.id);
    assert.deepEqual(rows.map(row => [row.id, row.created_revision]), objects.map((object, index) => [object.id, index - objects.length]));
  } finally { sql.close(); }

  const { token } = await f.issue(board.id);
  const sibling = await f.issue(board.id);
  const anotherBoard = await f.create('Tableau indépendant');
  const foreign = await f.issue(anotherBoard.id);
  const delegated = readPath(board.id);
  const items = delegated + '/items';
  const summary = { id: board.id, ...details, revision };
  assert.deepEqual(await f.read(token), { boards: [summary] });
  assert.deepEqual(await f.read(token, delegated), { board: summary });
  await f.read(token, readPath(anotherBoard.id), { status: 404, code: 'board_not_found' });
  const first = await f.read(token, items);
  assert.equal(first.revision, revision);
  assert.equal(first.items.length, 50);
  assert.ok(first.nextCursor);
  assert.deepEqual(first.items.map(item => item.id), objects.slice(0, 50).map(object => object.id));
  const publicCard = { id: task.id, type: 'card', ...bounds, text: task.text, description: task.cardDescription,
    status: 'doing', priority: 'high', estimate: 5, startDate: task.cardStartDate, dueDate: task.cardDueDate };
  assert.deepEqual(first.items[0], publicCard);
  assert.deepEqual(first.items[1], { id: image.id, type: 'image', ...bounds, rotation: 15 });
  assert.deepEqual(await f.read(token, items + '/' + task.id), { revision, item: publicCard });
  assert.equal(first.items.some(item => Object.hasOwn(item, 'tags') || Object.hasOwn(item, 'created_revision')), false);
  const exposed = JSON.stringify({ summary, first });
  for (const secret of [f.owner.id, f.member.id, f.owner.email, f.member.email, f.owner.name, f.member.name,
    privateLink, privateAlt, privateComment, pixel, token, 'Étiquette privée']) assert.equal(exposed.includes(secret), false);

  const [cursorPayload, signature] = first.nextCursor.split('.');
  const tampered = cursorPayload + '.' + (signature.startsWith('A') ? 'B' : 'A') + signature.slice(1);
  const query = '?cursor=' + first.nextCursor;
  await f.read(token, items + '?cursor=' + tampered, { status: 400, code: 'invalid_request' });
  await f.read(sibling.token, items + query, { status: 400, code: 'invalid_request' });
  await f.read(foreign.token, items + query, { status: 404, code: 'board_not_found' });
  await f.read(token, items + query + '&cursor=' + first.nextCursor, { status: 400, code: 'invalid_request' });

  const visibleInTail = objects[50];
  const deleted = objects[51];
  const added = { id: 'note-ajoutee', type: 'sticky', ...bounds, text: 'Créée après la première page' };
  await submit({ kind: 'update', objectId: visibleInTail.id, patch: { text: 'Édition confirmée' } });
  await submit({ kind: 'delete', objectId: deleted.id });
  const changedRevision = await submit({ kind: 'create', object: added });
  const tail = await f.read(token, items + query);
  assert.equal(tail.revision, changedRevision);
  assert.deepEqual(tail.items.map(item => item.id), objects.slice(50).filter(object => object.id !== deleted.id).map(object => object.id));
  assert.equal(tail.items[0].text, 'Édition confirmée');
  assert.equal(tail.nextCursor, null);
  await f.read(token, items + '/' + deleted.id, { status: 404, code: 'object_not_found' });
  assert.deepEqual(await f.read(token, items + '/' + added.id), { revision: changedRevision, item: added });
  const fresh = await f.read(token, items);
  assert.equal((await f.read(token, items + '?cursor=' + fresh.nextCursor)).items.at(-1).id, added.id);
});

test('restricted classification forbids delegation by the owner and invalidates earlier grants', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { organization } = await f.call('/api/organizations', { method: 'POST', status: 201, body: { name: 'Organisation du contrôle' } });
  const organizationPath = '/api/organizations/' + organization.id;
  const { space } = await f.call(organizationPath + '/spaces', { method: 'POST', status: 201, body: { name: 'Espace de suivi' } });
  const open = { id: 'public', name: 'Diffusion autorisée', color: 'blue', description: '', guidelineUrl: null };
  const restricted = { id: 'restricted', name: 'Accès interne', color: 'red', description: '', guidelineUrl: null, restrictReplication: true };
  const catalogPath = organizationPath + '/classification';
  const { state } = await f.call(catalogPath, { method: 'PUT',
    body: { expectedVersion: 0, catalog: { labels: [open, restricted], defaultId: open.id } } });
  await f.call(catalogPath + '/publish', { method: 'POST', body: { expectedVersion: state.version } });
  const board = await f.create('Tableau classifié', { spaceId: space.id });
  const path = boardPath(board.id);
  const { draftScope } = await f.call(path);
  let { classification } = await f.call(path + '/classification');
  const assign = async (labelId, reason) => {
    ({ classification } = await f.call(path + '/classification', { method: 'PUT',
      body: { expectedVersion: classification.version, catalogVersion: classification.catalogVersion, labelId, draftScope, ...(reason && { reason }) } }));
  };

  const before = await f.issue(board.id);
  assert.equal((await f.read(before.token, readPath(board.id))).board.id, board.id);
  // Un jeton de lecture n’ouvre que l’API de lecture : ni la miniature, ni l’administration de l’espace.
  for (const closed of [path + '/preview', organizationPath + '/overview', organizationPath + '/members?details=1']) {
    await f.call(closed, { actor: null, pin: f.owner.id, token: before.token, status: 401, code: 'unauthorized' });
  }
  await assign(restricted.id);
  assert.deepEqual(await f.call(grantPath(board.id)), { grants: [] });
  await f.issue(board.id, { status: 403, code: 'board_read_grant_restricted' });
  await f.read(before.token, readPath(board.id), { actor: f.owner, status: 403, code: 'board_read_grant_restricted' });
  await f.read(before.token, readPath(board.id) + '/changes', { status: 403, code: 'board_read_grant_restricted' });
  assert.equal((await f.call(path)).board.role, 'owner');
  await assign(open.id, 'Diffusion de synthèse validée pour la recette.');
  await f.read(before.token, '/boards', invalidGrant);
  assert.deepEqual(await f.call(grantPath(board.id)), { grants: [] });
  const after = await f.issue(board.id);
  assert.equal((await f.read(after.token)).boards[0].id, board.id);
  assert.deepEqual(await f.revoke(board.id, after.grant.id), { revoked: true });
  assert.deepEqual(await f.revoke(board.id, after.grant.id), { revoked: false });

  const audit = await f.call(organizationPath + '/audit?affected=' + board.id + '&type=board.read_grant.created&type=board.read_grant.revoked');
  assert.deepEqual(audit.events.map(event => [event.type, event.subjectId, event.actorId]), [
    ['board.read_grant.revoked', after.grant.id, f.owner.id],
    ['board.read_grant.created', after.grant.id, f.owner.id],
    ['board.read_grant.created', before.grant.id, f.owner.id],
  ]);
  assert.equal(JSON.stringify(audit).includes(before.token), false);
  assert.equal(JSON.stringify(audit).includes(after.token), false);
  assert.equal(JSON.stringify(audit).includes(grantInput.label), false);
});


test('board change pages retain a fixed range and protect prior history and private fields', { timeout: 18_000 }, async t => {
  const f = await fixture(t);
  const board = await f.create('Flux de recette');
  const another = await f.create('Flux différent');
  const path = readPath(board.id) + '/changes';
  const write = await f.open(board.id);
  const sticky = (id, text) => ({ id, type: 'sticky', text, ...bounds });
  await write({ kind: 'create', object: sticky('historical-note', 'Avant la délégation') });
  const start = await write({ kind: 'delete', objectId: 'historical-note' });
  const { grant, token } = await f.issue(board.id);
  const sibling = await f.issue(board.id);
  const other = await f.issue(another.id);

  const firstRange = { afterRevision: start, throughRevision: start, changes: [], nextCursor: null };
  assert.deepEqual(await f.read(token, path), firstRange);
  assert.deepEqual(await f.read(token, path + '?after=' + start), firstRange);
  await f.read(token, path + '?after=0', { status: 409, code: 'board_change_feed_reset_required' });
  await f.read(token, path + '?after=33', { status: 400, code: 'invalid_request' });
  for (const query of ['after=-1', 'after=1.0', 'after=9007199254740992', 'after=2&after=2', 'actor=private',
    'after=2&cursor=a', 'cursor=']) {
    await f.read(token, path + '?' + query, { status: 400, code: 'invalid_request' });
  }
  await f.read(undefined, path, { actor: f.owner, ...invalidGrant });
  await f.read(token, path, { method: 'POST', status: 404 });
  await f.read(token, path + '/historical-note', { status: 404 });

  const expected = [];
  const privateText = 'Texte interne synthétique à omettre';
  for (let index = 0; index < 51; index++) {
    const objectId = 'note-flux-' + index;
    const revision = await write({ kind: 'create', object: sticky(objectId, privateText) });
    expected.push({ kind: 'create', objectId, revision });
  }
  const objectId = 'note-flux-0';
  expected.push({ kind: 'update', objectId, revision: await write({ kind: 'update', objectId, patch: { text: 'Nouvelle version privée' } }) });
  expected.push({ kind: 'delete', objectId, revision: await write({ kind: 'delete', objectId }) });
  await f.call(boardPath(board.id) + '/comments', { method: 'POST', status: 201, body: { text: 'Commentaire privé synthétique' } });
  const throughRevision = expected.at(-1).revision;
  const first = await f.read(token, path + '?after=' + start);
  assert.deepEqual(first, { afterRevision: start, throughRevision, changes: expected.slice(0, 50), nextCursor: first.nextCursor });
  assert.match(first.nextCursor, /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]{43}$/u);
  const cursorQuery = '?cursor=' + first.nextCursor;
  const badCursor = first.nextCursor.replace(/\.(.)/u, (match, char) => char === 'A' ? '.B' : '.A');
  await f.read(token, path + '?cursor=' + badCursor, { status: 400, code: 'invalid_request' });
  await f.read(sibling.token, path + cursorQuery, { status: 400, code: 'invalid_request' });
  await f.read(other.token, path + cursorQuery, { status: 404, code: 'board_not_found' });

  const nextId = 'nouvelle-note';
  const laterRevision = await write({ kind: 'create', object: sticky(nextId, privateText) });
  const items = readPath(board.id) + '/items';
  const itemPage = await f.read(token, items);
  assert.ok(itemPage.nextCursor);
  await f.read(token, items + cursorQuery, { status: 400, code: 'invalid_request' });
  await f.read(token, path + '?cursor=' + itemPage.nextCursor, { status: 400, code: 'invalid_request' });

  const tail = await f.read(token, path + cursorQuery);
  assert.deepEqual(tail, { afterRevision: expected[49].revision, throughRevision, changes: expected.slice(50), nextCursor: null });
  assert.deepEqual(await f.read(token, path + cursorQuery), tail);
  assert.deepEqual(await f.read(token, path + '?after=' + throughRevision), {
    afterRevision: throughRevision, throughRevision: laterRevision,
    changes: [{ kind: 'create', objectId: nextId, revision: laterRevision }], nextCursor: null,
  });
  const exposed = JSON.stringify({ first, tail });
  for (const privateValue of [privateText, 'Nouvelle version privée', 'Commentaire privé synthétique', 'historical-note',
    f.owner.id, f.owner.email, f.owner.name, token]) assert.ok(!exposed.includes(privateValue));

  await f.revoke(board.id, grant.id);
  await f.read(token, path + cursorQuery, invalidGrant);
  assert.equal((await f.read(sibling.token, path)).changes.length, 50);
  f.advance(hour);
  await f.read(sibling.token, path, invalidGrant);
});

test('legacy bearer starts at migration and retains its original read permission', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const board = await f.create('Délégation déjà émise');
  const { token } = await f.issue(board.id);
  const submit = await f.open(board.id);
  const id = 'note-legacy';
  const current = await submit({ kind: 'create', object: { id, type: 'sticky', text: 'Avant activation', ...bounds } });
  const path = readPath(board.id) + '/changes';
  await f.restart(db => db.exec('DROP TRIGGER capture_board_read_grant_revision; ALTER TABLE board_read_grants DROP COLUMN feed_start_revision'));
  assert.equal((await f.read(token, readPath(board.id) + '/items/' + id)).item.text, 'Avant activation');
  assert.deepEqual(await f.read(token, path), { afterRevision: current, throughRevision: current, changes: [], nextCursor: null });
  await f.read(token, path + '?after=0', { status: 409, code: 'board_change_feed_reset_required' });
  const resumed = await f.open(board.id);
  const after = await resumed({ kind: 'update', objectId: id, patch: { text: 'Après activation' } });
  await f.restart();
  assert.deepEqual(await f.read(token, path), {
    afterRevision: current, throughRevision: after, changes: [{ objectId: id, kind: 'update', revision: after }], nextCursor: null,
  });
});

test('the change feed sees a private workshop contribution only on publication', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const board = await f.create('Atelier et lecture de recette');
  const { token } = await f.issue(board.id);
  const path = readPath(board.id) + '/changes';
  const workshop = body => f.call(boardPath(board.id) + '/private-workshop', { method: 'POST', body });
  const { round } = await workshop({ action: 'start', anonymous: true, allowOthersToClose: false });
  await workshop({ action: 'save-note', roundId: round.id, noteId: 'contribution-privee', text: 'Brouillon privé', x: 10, y: 20 });
  assert.deepEqual(await f.read(token, path), { afterRevision: 0, throughRevision: 0, changes: [], nextCursor: null });
  await workshop({ action: 'close', roundId: round.id });
  const snapshot = await f.call(boardPath(board.id));
  const [published] = snapshot.objects;
  assert.notEqual(published.id, 'contribution-privee');
  assert.deepEqual(await f.read(token, path), {
    afterRevision: 0, throughRevision: 1, changes: [{ objectId: published.id, kind: 'create', revision: 1 }], nextCursor: null,
  });
});
