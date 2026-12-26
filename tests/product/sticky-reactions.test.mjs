import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { on, once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createStickyReactions } from '../../server/sticky-reactions.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const watch = objectId => ({ type: 'sticky-reactions-watch', objectId });
const changed = objectId => ({ type: 'sticky-reactions-changed', objectId });
const reaction = (createdRevision, present = true) => ({ kind: 'approve', createdRevision, present });

async function fixture(t, restricted = false) {
  const db = await temporaryDatabase();
  let app = await startServer(db.path, { staticDir: null });
  const sockets = new Set();
  async function stop() {
    await Promise.all([...sockets].map(connection => connection.close()));
    sockets.clear();
    await app?.close();
    app = undefined;
  }
  t.after(async () => { try { await stop(); } finally { await db.close(); } });
  const [owner, commenter, viewer, outsider] = await Promise.all(['Lou', 'Jo', 'Ari', 'Léa'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path, { cookie: actor?.cookie, method, body,
    headers: { ...(actor && { 'X-Canevif-Account': actor.id }), ...headers },
  });
  let spaceId;
  if (restricted) {
    const org = await call(owner, '/api/organizations', 'POST', { name: 'Organisation de recette' });
    assert.equal(org.status, 201);
    const orgPath = `/api/organizations/${org.data.organization.id}`;
    const space = await call(owner, `${orgPath}/spaces`, 'POST', { name: 'Espace de recette' });
    assert.equal(space.status, 201);
    spaceId = space.data.space.id;
    for (const actor of [commenter, viewer]) {
      const { data: { token } } = await call(owner, `${orgPath}/invites`, 'POST', {});
      assert.equal((await call(actor, '/api/organization-invites/redeem', 'POST', { token })).status, 200);
    }
    const restrictedLabel = { id: 'interne', name: 'Interne', description: '', color: 'teal', guidelineUrl: null, restrictReplication: true };
    const open = { id: 'ouvert', name: 'Diffusion libre', description: '', color: 'blue', guidelineUrl: null };
    const catalog = await call(owner, `${orgPath}/classification`, 'PUT', {
      expectedVersion: 0, catalog: { labels: [open, restrictedLabel], defaultId: restrictedLabel.id },
    });
    assert.equal(catalog.status, 200, catalog.data.message);
    assert.equal((await call(owner, `${orgPath}/classification/publish`, 'POST', { expectedVersion: catalog.data.state.version })).status, 200);
  }
  const note = { id: randomUUID(), type: 'sticky', text: 'Réaction de recette', x: 0, y: 0, w: 200, h: 140 };
  const shape = { id: randomUUID(), type: 'rect', x: 300, y: 0, w: 100, h: 100 };
  const contents = { name: 'Réactions', objects: [note, shape] };
  const imported = spaceId
    ? await call(owner, '/api/boards/import-batch', 'POST', { spaceId, importId: randomUUID(), boards: [contents] })
    : await call(owner, '/api/boards/import', 'POST', contents);
  assert.equal(imported.status, 201);
  const boardId = (imported.data.board ?? imported.data.boards[0]).id;
  const board = `/api/boards/${boardId}`;
  const endpoint = `${board}/sticky-reactions/`;
  for (const [member, role] of [[commenter, 'commenter'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${board}/share`, 'POST', { email: member.email, role })).status, 200);
  }

  async function open(actor, capable = true, counts = false, names = false) {
    const connection = connectBoard(app.url, boardId, actor.cookie, capable
      ? [['account', actor.id], ['stickyReactions', '1'], ...(counts ? [['stickyReactionCounts', '1']] : []), ...(names ? [['stickyReactionNames', '1']] : [])] : []);
    sockets.add(connection);
    await connection.open;
    const snapshot = await connection.next(item => item.type === 'snapshot');
    return { connection, snapshot };
  }

  async function edit(client, fields) {
    const op = { id: randomUUID(), ...fields };
    client.connection.send({ type: 'op', draftScope: client.snapshot.draftScope, op });
    const response = await client.connection.next(item => item.op?.id === op.id || item.opId === op.id);
    assert.equal(response.type, 'op', response.code);
    return response;
  }

  return { db, owner, commenter, viewer, outsider, note, shape, board, endpoint, call, open, edit,
    async restart(factory = startServer) { await stop(); app = await factory(db.path, { staticDir: null }); },
  };
}

test('sticky reactions invalidate a watched note, stay private per account and survive restart', async t => {
  const f = await fixture(t);
  const path = f.endpoint + f.note.id;
  const read = actor => f.call(actor, path + '?revision=0');
  const { data: { createdRevision } } = await read(f.owner);
  assert.ok(createdRevision < 0, 'imports use negative generations');
  const write = (actor, present = true) => f.call(actor, path, 'PUT', reaction(createdRevision, present));
  const commenter = await f.open(f.commenter);
  const legacy = await f.open(f.viewer, false);
  const legacyChanges = [];
  legacy.connection.socket.on('message', raw => {
    const message = JSON.parse(String(raw));
    if (message.type === 'sticky-reactions-changed') legacyChanges.push(message);
  });
  assert.equal(commenter.snapshot.stickyReactions, true);
  assert.equal(legacy.snapshot.stickyReactions, undefined);
  commenter.connection.send(watch(f.note.id));
  assert.deepEqual(await commenter.connection.next(item => item.type === 'sticky-reactions-changed'), changed(f.note.id));
  const invalidation = (async () => {
    for await (const [raw] of on(commenter.connection.socket, 'message', { signal: AbortSignal.timeout(4_000) })) {
      const message = JSON.parse(String(raw));
      if (message.type === 'sticky-reactions-changed') return message;
    }
  })();
  const first = await write(f.owner);
  assert.deepEqual(first.data, { createdRevision, writable: true, reactions: [{ kind: 'approve', count: 1, mine: true }] });
  assert.deepEqual(await invalidation, changed(f.note.id));
  assert.deepEqual(await write(f.owner), first);
  assert.deepEqual((await read(f.commenter)).data.reactions, [{ kind: 'approve', count: 1, mine: false }]);
  assert.deepEqual((await write(f.commenter)).data.reactions, [{ kind: 'approve', count: 2, mine: true }]);
  assert.deepEqual((await read(f.viewer)).data, { createdRevision, writable: false, reactions: [{ kind: 'approve', count: 2 }] });
  assert.equal((await write(f.viewer)).status, 403);
  assert.equal((await read(f.outsider)).status, 404);
  assert.equal((await read(null)).status, 401);
  assert.equal((await f.call(f.owner, path + '?revision=0', 'GET', undefined, { 'X-Canevif-Account': f.viewer.id })).status, 403);
  assert.equal((await f.call(f.owner, f.endpoint + f.shape.id + '?revision=0')).data.code, 'object_not_found');
  assert.equal((await f.call(f.owner, path, 'PUT', { ...reaction(createdRevision), userId: f.commenter.id })).status, 400);
  const removed = await write(f.owner, false);
  assert.deepEqual(removed.data.reactions, [{ kind: 'approve', count: 1, mine: false }]);
  assert.deepEqual(await write(f.owner, false), removed);

  const editor = await f.open(f.owner);
  const move = await f.edit(editor, { kind: 'update', objectId: f.note.id, patch: { x: 40 } });
  await legacy.connection.next(item => item.op?.id === move.op.id);
  assert.deepEqual(legacyChanges, []);
  assert.deepEqual((await read(f.viewer)).data.reactions, [{ kind: 'approve', count: 1 }]);

  const workshop = `${f.board}/private-workshop`;
  const started = await f.call(f.owner, workshop, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  assert.equal((await read(f.viewer)).data.code, 'sticky_reactions_private_workshop');
  assert.equal((await write(f.owner)).data.code, 'sticky_reactions_private_workshop');
  assert.equal((await f.call(f.owner, workshop, 'POST', { action: 'close', roundId: started.data.round.id })).status, 200);
  await f.restart();
  assert.deepEqual((await read(f.commenter)).data.reactions, [{ kind: 'approve', count: 1, mine: true }]);
  assert.deepEqual((await read(f.owner)).data.reactions, [{ kind: 'approve', count: 1, mine: false }]);
});

test('members read who reacted on demand, in a bounded list, and never during a private round', async t => {
  const f = await fixture(t);
  const path = f.endpoint + f.note.id;
  const read = (actor, query = '&names=1', headers) => f.call(actor, `${path}?revision=0${query}`, 'GET', undefined, headers);
  const { data: { createdRevision } } = await read(f.owner);
  const write = actor => f.call(actor, path, 'PUT', reaction(createdRevision));
  assert.deepEqual((await write(f.owner)).data.reactions, [{ kind: 'approve', count: 1, mine: true }], 'une écriture ne nomme personne');
  assert.equal((await write(f.commenter)).status, 200);

  assert.deepEqual((await read(f.owner)).data.reactions, [{ kind: 'approve', count: 2, mine: true, names: ['Jo'] }]);
  assert.deepEqual((await read(f.viewer)).data, { createdRevision, writable: false,
    reactions: [{ kind: 'approve', count: 2, mine: false, names: ['Jo', 'Lou'] }] });
  assert.deepEqual((await read(f.viewer, '')).data.reactions, [{ kind: 'approve', count: 2 }], 'sans demande, aucun nom');
  assert.equal((await read(f.outsider)).status, 404);
  assert.equal((await read(null)).status, 401);
  assert.equal((await read(f.owner, '&names=1', { 'X-Canevif-Account': f.viewer.id })).status, 403);
  for (const query of ['&names=0', '&names=Jo', '&names=1&names=1', '&names=1&all=1']) assert.equal((await read(f.owner, query)).status, 400, query);

  assert.deepEqual((await read(f.viewer, '&names=approve')).data.reactions, [{ kind: 'approve', count: 2, mine: false, names: ['Jo', 'Lou'] }]);
  assert.deepEqual((await read(f.viewer, '&names=love')).data.reactions, []);

  const boardId = f.board.split('/').at(-1);
  const db = new DatabaseSync(f.db.path);
  try {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(f.owner.id);
    const columns = Object.keys(user);
    const add = db.prepare(`INSERT INTO users (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`);
    const join = db.prepare('INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, ?)');
    const react = db.prepare(`INSERT INTO board_sticky_reactions (board_id, object_id, created_revision, user_id, kind) VALUES (?, ?, ?, ?, 'love')`);
    for (let index = 10; index < 35; index++) {
      const id = randomUUID();
      add.run(...columns.map(key => key === 'id' ? id : key === 'name' ? `Membre ${index}` : key === 'email' ? `membre-${index}@example.test` : user[key]));
      // La première personne a quitté le tableau, la deuxième ne peut plus réagir : comptées, plus nommées.
      if (index !== 10) join.run(boardId, id, index === 11 ? 'viewer' : 'commenter');
      react.run(boardId, f.note.id, createdRevision, id);
    }
  } finally { db.close(); }
  const love = (await read(f.owner)).data.reactions.find(({ kind }) => kind === 'love');
  assert.equal(love.count, 25);
  assert.deepEqual(love.names, Array.from({ length: 20 }, (_, index) => `Membre ${index + 12}`));
  assert.deepEqual((await read(f.owner, '&names=love')).data.reactions, [love]);

  assert.equal((await f.open(f.viewer, true, false, true)).snapshot.stickyReactionNames, true);
  assert.equal((await f.open(f.viewer)).snapshot.stickyReactionNames, undefined);

  const started = await f.call(f.owner, `${f.board}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  for (const actor of [f.owner, f.viewer]) {
    const refused = await read(actor);
    assert.equal(refused.data.code, 'sticky_reactions_private_workshop');
    assert.equal(refused.data.reactions, undefined);
  }
});

test('visible note counts are scoped to one pinned board connection and carry only public totals', async t => {
  const f = await fixture(t, true);
  const path = f.endpoint + f.note.id;
  const { data: { createdRevision } } = await f.call(f.owner, path + '?revision=0');
  const reader = await f.open(f.viewer, true, true);
  const older = await f.open(f.viewer);
  assert.equal(older.snapshot.stickyReactionCounts, undefined);
  assert.equal(reader.snapshot.stickyReactionCounts, true);
  const olderMessages = [];
  older.connection.socket.on('message', raw => olderMessages.push(JSON.parse(String(raw)).type));
  const noticeIds = [];
  reader.connection.socket.on('message', raw => {
    const message = JSON.parse(String(raw));
    if (message.type === 'sticky-reaction-counts-changed') noticeIds.push(message.watchId);
  });

  async function read(objectIds, observedRevision = 0) {
    const watchId = randomUUID();
    reader.connection.send({ type: 'sticky-reaction-counts-watch', watchId, objectIds, observedRevision });
    const frame = await reader.connection.next(item => item.watchId === watchId);
    return { watchId, frame };
  }
  const first = await read([f.note.id, f.shape.id]);
  assert.deepEqual(first.frame, { type: 'sticky-reaction-counts', watchId: first.watchId, notes: [] });
  assert.equal((await f.call(f.owner, path, 'PUT', reaction(createdRevision))).status, 200);
  assert.deepEqual(await reader.connection.next(item => item.type === 'sticky-reaction-counts-changed'), {
    type: 'sticky-reaction-counts-changed', watchId: first.watchId,
  });
  assert.equal((await f.call(f.commenter, path, 'PUT', { ...reaction(createdRevision), kind: 'celebrate' })).status, 200);
  const second = await read([f.note.id, f.shape.id]);
  assert.deepEqual(second.frame, { type: 'sticky-reaction-counts', watchId: second.watchId, notes: [
    { objectId: f.note.id, reactions: [{ kind: 'approve', count: 1 }, { kind: 'celebrate', count: 1 }] },
  ] });
  assert.deepEqual(noticeIds, [first.watchId]);
  reader.connection.send({ type: 'sticky-reaction-counts-watch', watchId: randomUUID(), observedRevision: 0,
    objectIds: Array.from({ length: 481 }, () => randomUUID()) });
  assert.equal((await reader.connection.next(item => item.type === 'error')).code, 'invalid_request');
  const { data: scene } = await f.call(f.viewer, f.board);
  assert.equal(scene.revision, 0);
  assert.deepEqual(scene.objects.find(object => object.id === f.note.id), f.note);

  const workshop = `${f.board}/private-workshop`;
  const started = await f.call(f.owner, workshop, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  const blocked = await read([f.note.id]);
  assert.deepEqual(blocked.frame, { type: 'sticky-reaction-counts', watchId: blocked.watchId, notes: [] });
  assert.equal((await f.call(f.owner, workshop, 'POST', { action: 'close', roundId: started.data.round.id })).status, 200);

  const writer = await f.open(f.owner);
  await f.edit(writer, { kind: 'delete', objectId: f.note.id });
  const restored = await f.edit(writer, { kind: 'create', object: f.note });
  const stale = await read([f.note.id]);
  assert.deepEqual(stale.frame.notes, []);
  assert.equal((await f.call(f.owner, path, 'PUT', reaction(restored.revision))).status, 200);
  assert.deepEqual((await read([f.note.id])).frame.notes, []);
  assert.deepEqual((await read([f.note.id], restored.revision)).frame.notes,
    [{ objectId: f.note.id, reactions: [{ kind: 'approve', count: 1 }] }]);
  assert.equal(noticeIds.includes(stale.watchId), false);
  await older.connection.next(item => item.op?.id === restored.op.id);
  assert.equal(olderMessages.some(type => type.startsWith('sticky-reaction-counts')), false);
});

test('authorized members can react inside a copy-restricted board while the archive remains unavailable', async t => {
  const f = await fixture(t, true);
  const archive = await f.call(f.commenter, `${f.board}/native-archive`);
  assert.equal(archive.status, 403);
  assert.equal(archive.data.code, 'board_replication_restricted');
  const path = f.endpoint + f.note.id;
  const read = await f.call(f.commenter, `${path}?revision=0`);
  assert.equal(read.status, 200, read.data.message);
  const watched = await f.open(f.viewer);
  watched.connection.send(watch(f.note.id));
  await watched.connection.next(message => message.type === 'sticky-reactions-changed');
  const write = await f.call(f.commenter, path, 'PUT', reaction(read.data.createdRevision));
  assert.equal(write.status, 200, write.data.message);
  assert.deepEqual(await watched.connection.next(message => message.type === 'sticky-reactions-changed'), changed(f.note.id));
  const viewer = await f.call(f.viewer, `${path}?revision=0`);
  assert.deepEqual(viewer.data.reactions, [{ kind: 'approve', count: 1 }]);
  assert.equal((await f.call(f.outsider, `${path}?revision=0`)).status, 404);
});

test('direct clicks toggle the current account atomically, keep other people’s choices and reject an old incarnation', async t => {
  const f = await fixture(t);
  const path = f.endpoint + f.note.id;
  const toggle = (actor, observedRevision = 0, headers) =>
    f.call(actor, path, 'PATCH', { kind: 'approve', observedRevision }, headers);
  const capability = await f.open(f.commenter, true, true);
  const legacy = await f.open(f.commenter);
  assert.equal(capability.snapshot.stickyReactionToggle, true);
  assert.equal(legacy.snapshot.stickyReactionToggle, undefined);
  assert.deepEqual((await toggle(f.owner)).data, { present: true });
  const concurrent = await Promise.all([toggle(f.commenter), toggle(f.commenter)]);
  assert.deepEqual(concurrent.map(result => result.status), [200, 200]);
  assert.deepEqual(concurrent.map(result => result.data.present).sort(), [false, true]);
  assert.deepEqual((await f.call(f.commenter, path + '?revision=0')).data.reactions,
    [{ kind: 'approve', count: 1, mine: false }]);
  assert.deepEqual((await toggle(f.commenter)).data, { present: true });
  assert.deepEqual((await toggle(f.commenter)).data, { present: false });
  assert.equal((await toggle(f.viewer)).status, 403);
  assert.equal((await toggle(f.outsider)).status, 404);
  assert.equal((await toggle(f.owner, 0, { 'X-Canevif-Account': f.commenter.id })).status, 403);
  assert.equal((await toggle(f.owner, 50)).data.code, 'object_replaced');
  const workshop = `${f.board}/private-workshop`;
  const started = await f.call(f.owner, workshop, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  assert.equal((await toggle(f.owner)).data.code, 'sticky_reactions_private_workshop');
  assert.equal((await f.call(f.owner, workshop, 'POST', { action: 'close', roundId: started.data.round.id })).status, 200);
  const editor = await f.open(f.owner);
  await f.edit(editor, { kind: 'delete', objectId: f.note.id });
  const replaced = await f.edit(editor, { kind: 'create', object: f.note });
  assert.equal((await toggle(f.commenter)).data.code, 'object_replaced');
  assert.deepEqual((await f.call(f.viewer, path + `?revision=${replaced.revision}`)).data.reactions, []);
});

const previous = process.env.CANEVIF_STICKY_REACTIONS_PREVIOUS;

test('recreating the same note in the previous binary ends the durable reaction incarnation', {
  skip: previous ? false : 'Set CANEVIF_STICKY_REACTIONS_PREVIOUS to the exact predecessor server/index.mjs.',
}, async t => {
  const f = await fixture(t);
  const path = f.endpoint + f.note.id;
  const { data: { createdRevision } } = await f.call(f.owner, path + '?revision=0');
  assert.equal((await f.call(f.owner, path, 'PUT', reaction(createdRevision))).status, 200);
  const { createCanevifServer } = await import(pathToFileURL(previous).href);
  await f.restart(async (dbPath, options) => {
    const app = createCanevifServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
  });
  const old = await f.open(f.owner);
  assert.equal(old.snapshot.stickyReactions, undefined);
  assert.equal((await f.call(f.owner, path + '?revision=0')).status, 404);
  await f.edit(old, { kind: 'delete', objectId: f.note.id });
  const recreated = await f.edit(old, { kind: 'create', object: f.note });
  await f.restart();
  const reopened = await f.call(f.owner, path + `?revision=${recreated.revision}`);
  assert.deepEqual(reopened.data, { createdRevision: recreated.revision, writable: true, reactions: [] });
  assert.equal((await f.call(f.owner, path, 'PUT', reaction(createdRevision))).status, 409);
  assert.equal((await f.call(f.owner, path + '?revision=0')).status, 409);
  const db = new DatabaseSync(f.db.path, { readOnly: true });
  try { assert.equal(db.prepare('SELECT count(*) AS count FROM board_sticky_reactions').get().count, 0); }
  finally { db.close(); }
});

test('une vue de 480 post-it dit ses propres réactions, et ne lit que les post-it demandés', async t => {
  const f = await fixture(t);
  const path = f.endpoint + f.note.id;
  const { data: { createdRevision } } = await f.call(f.owner, path + '?revision=0');
  for (const [actor, kind] of [[f.owner, 'approve'], [f.commenter, 'approve'], [f.commenter, 'love']]) {
    assert.equal((await f.call(actor, path, 'PUT', { ...reaction(createdRevision), kind })).status, 200);
  }
  const seen = async actor => {
    const { connection, snapshot } = await f.open(actor, true, true);
    assert.equal(snapshot.stickyReactionCountsLimit, 480);
    connection.send({ type: 'sticky-reaction-counts-watch', watchId: 'vue', observedRevision: 0,
      objectIds: [f.note.id, ...Array.from({ length: 479 }, () => randomUUID())] });
    return (await connection.next(item => item.watchId === 'vue')).notes[0].reactions;
  };
  assert.deepEqual(await seen(f.owner), [{ kind: 'approve', count: 2, mine: true }, { kind: 'love', count: 1 }]);
  assert.deepEqual(await seen(f.viewer), [{ kind: 'approve', count: 2 }, { kind: 'love', count: 1 }]);
  const db = new DatabaseSync(f.db.path);
  try {
    let query;
    createStickyReactions({ prepare: sql => { if (sql.includes('requested')) query = sql; return db.prepare(sql); } });
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${query}`).all({ ids: '[]', boardId: '', revision: 0, userId: '' }).map(({ detail }) => detail);
    assert.match(plan[0], /requested/u, plan.join('\n'));
  } finally { db.close(); }
});
