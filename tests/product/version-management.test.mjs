import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const zone = text => ({ id: randomUUID(), type: 'frame', text, x: 0, y: 0, w: 320, h: 240 });

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const people = await Promise.all(['Propriétaire', 'Édition', 'Lecture', 'Compte extérieur'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, pin = actor?.id) => request(app.url, path, { cookie: actor?.cookie, method, body,
    headers: { Origin: app.url, ...(pin && { 'X-Canevif-Account': pin }) } });
  async function ok(status, ...input) {
    const result = await call(...input);
    assert.equal(result.status, status, JSON.stringify(result.data));
    return result.data;
  }
  function sql(work) {
    const db = new DatabaseSync(database.path);
    try { return work(db); } finally { db.close(); }
  }
  async function shared(owner, spaceId) {
    const { board } = await ok(201, owner, '/api/boards/import', 'POST', { name: 'Atelier', objects: [zone('Ouverture'), zone('Bilan')], ...(spaceId && { spaceId }) });
    return { id: board.id, path: `/api/boards/${board.id}`, versions: `/api/boards/${board.id}/versions` };
  }
  const save = async (owner, board, name) => (await ok(201, owner, board.versions, 'POST', { name })).version;
  return { url: app.url, people, call, ok, sql, shared, save };
}

test('only the owner renames a named version, and a stale window never overwrites a newer name', { timeout: 15_000 }, async t => {
  const { people: [owner, editor, reader, outsider], call, ok, sql, shared, save } = await fixture(t);
  const board = await shared(owner);
  await ok(200, owner, `${board.path}/share`, 'POST', { email: editor.email, role: 'editor' });
  await ok(200, owner, `${board.path}/share`, 'POST', { email: reader.email, role: 'viewer' });
  const version = await save(owner, board, 'Brouillon');
  const path = `${board.versions}/${version.id}`;
  const rename = { name: '  Avant la revue  ', expectedName: 'Brouillon' };
  assert.equal((await ok(200, owner, board.versions)).manage, true);

  for (const [actor, status] of [[null, 401], [editor, 403], [reader, 403], [outsider, 404]]) {
    assert.equal((await call(actor, path, 'PATCH', rename)).status, status);
  }
  for (const pin of [null, editor.id]) assert.equal((await call(owner, path, 'PATCH', rename, pin)).data.code, 'version_account_changed');
  for (const body of [{ name: 'Seul' }, { name: '  ', expectedName: 'Brouillon' }, { name: 'x'.repeat(121), expectedName: 'Brouillon' },
    { ...rename, expectedName: null }, { ...rename, extra: true }]) assert.equal((await call(owner, path, 'PATCH', body)).status, 400);
  assert.equal((await call(owner, `${board.versions}/${randomUUID()}`, 'PATCH', rename)).status, 404);
  const other = await shared(owner);
  assert.equal((await call(owner, `${other.versions}/${version.id}`, 'PATCH', rename)).status, 404);
  assert.deepEqual((await ok(200, owner, board.versions)).versions, [version]);

  // La relecture partagée, déjà lue, porte aussitôt le nouveau nom.
  const { replay } = await ok(201, owner, `${board.path}/replays`, 'POST', { versionId: version.id });
  assert.equal((await ok(200, reader, `${board.path}/replays/${replay.id}`)).version.name, 'Brouillon');
  assert.deepEqual((await ok(200, owner, path, 'PATCH', rename)).version, { ...version, name: 'Avant la revue' });
  assert.deepEqual((await ok(200, owner, board.versions)).versions, [{ ...version, name: 'Avant la revue' }]);
  assert.equal((await ok(200, reader, `${board.path}/replays/${replay.id}`)).version.name, 'Avant la revue');
  assert.equal((await call(owner, path, 'PATCH', { ...rename, name: 'Autre' })).data.code, 'version_name_changed');

  // Un tableau archivé garde ses versions telles quelles jusqu’à sa restauration.
  const kept = await save(owner, other, 'Dernier état');
  await ok(200, owner, `${other.path}/archive`, 'POST');
  assert.equal((await call(owner, `${other.versions}/${kept.id}`, 'PATCH', { name: 'Autre', expectedName: kept.name })).status, 404);
  assert.equal((await call(owner, `${other.versions}/${kept.id}`, 'DELETE')).status, 404);
  assert.equal(sql(db => db.prepare('SELECT name FROM board_versions WHERE id = ?').get(kept.id).name), kept.name);

  // Une version automatique n’a pas de nom choisi : elle ne se renomme ni ne se supprime à la demande.
  const automatic = `auto-${randomUUID()}`;
  sql(db => db.prepare(`INSERT INTO board_auto_versions (id, board_id, name, revision, created_at, thumbnail_color, object_count, byte_count, snapshot)
    VALUES (?, ?, 'Version automatique', 0, ?, '#ffffff', 0, 2, '[]')`).run(automatic, board.id, new Date().toISOString()));
  assert.equal((await call(owner, `${board.versions}/${automatic}`, 'PATCH', { name: 'Choisi', expectedName: 'Version automatique' })).status, 404);
  assert.equal((await call(owner, `${board.versions}/${automatic}`, 'DELETE')).status, 404);
  assert.equal((await ok(200, owner, board.versions)).versions.length, 2);
});

test('deleting a version closes its shared replay, keeps its copies and frees its slot', { timeout: 25_000 }, async t => {
  const { people: [owner, editor, reader, outsider], call, ok, sql, shared, save } = await fixture(t);
  const { organization } = await ok(201, owner, '/api/organizations', 'POST', { name: 'Recette' });
  const { space } = await ok(201, owner, `/api/organizations/${organization.id}/spaces`, 'POST', { name: 'Projets' });
  const { token } = await ok(201, owner, `/api/organizations/${organization.id}/invites`, 'POST', {});
  await ok(200, reader, '/api/organization-invites/redeem', 'POST', { token });
  const { board: created } = await ok(201, owner, '/api/boards', 'POST', { name: 'Atelier', spaceId: space.id });
  const board = { id: created.id, path: `/api/boards/${created.id}`, versions: `/api/boards/${created.id}/versions` };
  const version = await save(owner, board, 'À supprimer');
  const path = `${board.versions}/${version.id}`;
  for (const [actor, status] of [[null, 401], [editor, 404], [outsider, 404]]) assert.equal((await call(actor, path, 'DELETE')).status, status);
  for (const pin of [null, reader.id]) assert.equal((await call(owner, path, 'DELETE', undefined, pin)).data.code, 'version_account_changed');

  // Un tableau gelé garde toutes ses versions.
  sql(db => db.prepare('INSERT INTO board_retention_holds (board_id, organization_id, held_at, version) VALUES (?, ?, ?, 1)').run(board.id, organization.id, Date.now()));
  const frozen = await call(owner, path, 'DELETE');
  assert.deepEqual([frozen.status, frozen.data.code], [409, 'board_retention_hold']);
  assert.equal((await ok(200, owner, board.versions)).versions.length, 1);
  sql(db => db.prepare('UPDATE board_retention_holds SET held_at = NULL WHERE board_id = ?').run(board.id));

  const { board: copy } = await ok(201, owner, path, 'POST', { name: 'Copie de la version' });
  for (let index = 1; index < 20; index++) await save(owner, board, `Version ${index}`);
  assert.equal((await call(owner, board.versions, 'POST', { name: 'De trop' })).status, 409);

  assert.deepEqual(await ok(200, owner, path, 'DELETE'), { removed: true });
  assert.equal((await call(owner, path, 'DELETE')).status, 404);
  assert.equal((await call(owner, path)).status, 404);
  assert.equal((await ok(200, owner, board.versions)).versions.some(({ id }) => id === version.id), false);
  await save(owner, board, 'Place retrouvée');
  assert.equal((await ok(200, owner, `/api/boards/${copy.id}`)).board.name, 'Copie de la version');
  const [remaining] = (await ok(200, owner, board.versions)).versions;
  await ok(200, owner, `${board.versions}/${remaining.id}`, 'PATCH', { name: 'Version relue', expectedName: remaining.name });
  // Le journal dit laquelle : supprimée, elle n’est plus dans la liste.
  const events = async type => (await ok(200, owner, `/api/organizations/${organization.id}/audit?type=${type}`)).events
    .map(({ actorId, boardId, subjectId }) => ({ actorId, boardId, subjectId }));
  assert.deepEqual(await events('board.version.deleted'), [{ actorId: owner.id, boardId: board.id, subjectId: version.id }]);
  assert.deepEqual(await events('board.version.renamed'), [{ actorId: owner.id, boardId: board.id, subjectId: remaining.id }]);
});

test('every open page of the owner learns that the list of versions changed, and nobody else does', { timeout: 15_000 }, async t => {
  const { url, people: [owner, editor], ok, shared, save } = await fixture(t);
  const board = await shared(owner);
  await ok(200, owner, `${board.path}/share`, 'POST', { email: editor.email, role: 'editor' });
  const [mine, theirs] = [owner, editor].map(actor => connectBoard(url, board.id, actor.cookie));
  t.after(() => Promise.all([mine, theirs].map(socket => socket.close())));
  for (const socket of [mine, theirs]) { await socket.open; await socket.next(({ type }) => type === 'snapshot'); }
  const announcements = [];
  for (const [name, socket] of [['propriétaire', mine], ['édition', theirs]]) socket.socket.on('message', raw => {
    if (JSON.parse(raw.toString()).type === 'versions-changed') announcements.push(name);
  });
  const announced = () => mine.next(({ type }) => type === 'versions-changed');
  let next = announced();
  const version = await save(owner, board, 'Première');
  await next;
  next = announced();
  await ok(200, owner, `${board.versions}/${version.id}`, 'PATCH', { name: 'Renommée', expectedName: 'Première' });
  await next;
  next = announced();
  await ok(200, owner, `${board.versions}/${version.id}`, 'DELETE');
  await next;
  // Une opération ordinaire suit : tout ce qui devait partir avant elle est arrivé.
  const op = { id: randomUUID(), kind: 'create', object: zone('Suite') };
  const received = theirs.next(message => message.op?.id === op.id);
  mine.send({ type: 'op', op });
  await received;
  assert.deepEqual(announcements, ['propriétaire', 'propriétaire', 'propriétaire']);
});

test('a reader loses the shared replay as soon as its version is deleted', { timeout: 15_000 }, async t => {
  const { people: [owner, , reader], call, ok, shared, save } = await fixture(t);
  const board = await shared(owner);
  await ok(200, owner, `${board.path}/share`, 'POST', { email: reader.email, role: 'viewer' });
  const [first, second] = [await save(owner, board, 'Première'), await save(owner, board, 'Seconde')];
  const [{ replay }, { replay: kept }] = [await ok(201, owner, `${board.path}/replays`, 'POST', { versionId: first.id }),
    await ok(201, owner, `${board.path}/replays`, 'POST', { versionId: second.id })];
  await ok(200, reader, `${board.path}/replays/${replay.id}`);
  assert.equal((await call(reader, `${board.versions}/${first.id}`, 'DELETE')).status, 403);
  await ok(200, owner, `${board.versions}/${first.id}`, 'DELETE');
  assert.equal((await call(reader, `${board.path}/replays/${replay.id}`)).data.code, 'version_replay_unavailable');
  assert.equal((await ok(200, reader, `${board.path}/replays/${kept.id}`)).version.name, 'Seconde');
  assert.deepEqual((await ok(200, reader, `${board.path}/replays`)).replays.map(({ id }) => id), [kept.id]);
});
