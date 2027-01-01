import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const pathOf = board => `/api/boards/${board.id}`;
const copiesOf = board => `${pathOf(board)}/synced-copies`;
const note = (text, id = randomUUID()) => ({ id, type: 'sticky', text, x: 40, y: 60, w: 180, h: 100,
  fill: '#ffe29d', color: '#37465a', textColor: '#231b42', fontSize: 19, opacity: 0.8, tags: ['privé'] });

async function fixture(t) {
  const database = await temporaryDatabase();
  const launch = () => startServer(database.path, { secureCookies: false, staticDir: null });
  const sockets = [];
  let service;
  async function stop() {
    try { await Promise.all(sockets.splice(0).map(live => live.close())); }
    finally {
      await service?.close();
      service = undefined;
    }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  service = await launch();

  async function call(actor, path, { method = 'GET', body, pin = actor?.id, status = 200, code } = {}) {
    const response = await fetch(service.url + path, {
      method, signal: AbortSignal.timeout(5_000), headers: {
        'X-Canevif-Language': 'fr', ...(actor && { Cookie: actor.cookie }), ...(pin && { 'X-Canevif-Account': pin }),
        ...(method !== 'GET' && { Origin: service.url }), ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    assert.equal(response.status, status, `${method} ${path} ${data.code ?? ''}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (code) assert.equal(data.code, code);
    return data;
  }

  async function board(actor, name, spaceId) {
    const response = await call(actor, '/api/boards', { method: 'POST', body: { name, spaceId }, status: 201 });
    return response.board;
  }

  function share(owner, member, board, role) {
    return call(owner, `${pathOf(board)}/share`, { method: 'POST', body: { email: member.email, role } });
  }

  async function observe(actor, board) {
    const live = connectBoard(service.url, board.id, actor.cookie);
    sockets.push(live);
    const frames = [];
    live.socket.on('message', message => frames.push(JSON.parse(message.toString())));
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    return { live, snapshot, frames, scope: snapshot.draftScope };
  }

  async function restart({ legacyScope } = {}) {
    await stop();
    if (legacyScope) {
      const db = new DatabaseSync(database.path);
      try {
        // Reproduce an editable board created before per-member scopes were backfilled.
        const deleted = db.prepare('DELETE FROM board_draft_scopes WHERE board_id = ? AND user_id = ?')
          .run(legacyScope.boardId, legacyScope.userId);
        assert.equal(deleted.changes, 1);
      } finally {
        db.close();
      }
    }
    service = await launch();
  }

  return { call, board, share, observe, restart, actor: name => account(service.url, name) };
}

function requestLink(sourceBoard, sourceObject, draftScope, id = randomUUID()) {
  return { id, sourceBoardId: sourceBoard.id, sourceObjectId: sourceObject.id, draftScope, x: 320, y: 240 };
}

function link(f, actor, target, body, status = 201, code) {
  return f.call(actor, copiesOf(target), { method: 'POST', body, status, code });
}

function project(copyId, board, object) {
  const { type, text, fill, color, textColor, fontSize, opacity } = object;
  return { id: copyId, content: { type, text, fill, color, textColor, fontSize, opacity },
    source: { boardId: board.id, objectId: object.id } };
}

async function commit({ live, scope }, operation, rejection) {
  const op = { id: randomUUID(), ...operation };
  live.send({ type: 'op', op, draftScope: scope });
  const result = await live.next(event => event.op?.id === op.id || event.opId === op.id);
  if (rejection) {
    assert.equal(result.type, 'error');
    assert.equal(result.code, rejection);
  } else assert.equal(result.type, 'op', result.code);
  return result;
}

function assertNeutral(value, source, object) {
  const serialized = JSON.stringify(value);
  for (const privateValue of [source.id, source.name, object.id, object.text, object.fill]) {
    assert.ok(!serialized.includes(privateValue), 'La scène cible révèle une valeur de l’original.');
  }
}

async function drain({ live }) {
  const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
  live.socket.ping();
  await pong;
}

test('linked copies keep the target scene neutral and resolve the live original separately for each current reader', { timeout: 24_000 }, async t => {
  const f = await fixture(t);
  const [owner, both, targetOnly] = await Promise.all(['Propriétaire de recette', 'Lecteur des deux tableaux', 'Lecteur de la cible']
    .map(f.actor));
  const source = await f.board(owner, 'Tableau original privé de recette');
  const target = await f.board(owner, 'Tableau de synthèse');
  await f.share(owner, both, source, 'viewer');
  await f.share(owner, both, target, 'editor');
  await f.share(owner, targetOnly, target, 'viewer');

  let sourceWriter = await f.observe(owner, source);
  let targetWriter = await f.observe(owner, target);
  assert.ok(sourceWriter.scope && targetWriter.scope && sourceWriter.scope !== targetWriter.scope);
  const original = note('Original confidentiel de recette.');
  await commit(sourceWriter, { kind: 'create', object: original });
  const { draftScope: bothTargetScope } = await f.call(both, pathOf(target));
  assert.ok(bothTargetScope);
  await link(f, both, target, requestLink(source, original, bothTargetScope), 403, 'forbidden');
  await f.share(owner, both, target, 'viewer');

  const [allowed, redacted] = await Promise.all([f.observe(both, target), f.observe(targetOnly, target)]);
  assert.equal(allowed.snapshot.board.role, 'viewer');
  assert.equal(redacted.snapshot.board.role, 'viewer');
  assert.deepEqual(await f.call(targetOnly, copiesOf(target)), { copies: [] });
  await f.call(owner, copiesOf(target), { pin: null, status: 403, code: 'synced_copy_account_changed' });
  await f.call(owner, copiesOf(target), { pin: both.id, status: 403, code: 'synced_copy_account_changed' });
  await f.call(null, copiesOf(target), { status: 401 });
  await link(f, owner, target, requestLink(source, original, sourceWriter.scope), 403, 'write_scope_changed');
  await link(f, targetOnly, target, requestLink(source, original, targetWriter.scope), 403, 'forbidden');
  await link(f, owner, target, requestLink(source, { id: randomUUID() }, targetWriter.scope), 409, 'synced_copy_source_unavailable');
  assert.equal((await f.call(owner, pathOf(target))).revision, targetWriter.snapshot.revision);

  const body = requestLink(source, original, targetWriter.scope);
  const created = await link(f, owner, target, body);
  assert.ok(created.copyId && created.copyId !== original.id);
  assert.equal(created.revision, targetWriter.snapshot.revision + 1);
  for (const reader of [allowed, redacted]) {
    const event = await reader.live.next(message => message.type === 'op' && message.op.object?.id === created.copyId);
    assert.equal(event.revision, created.revision);
    assert.equal(event.op.object.type, 'rect');
    assert.equal(event.op.object.text, 'Copie liée');
    assertNeutral(event, source, original);
    assert.deepEqual(await reader.live.next(message => message.type === 'synced-copies-added'), { type: 'synced-copies-added' });
  }

  assert.deepEqual(await link(f, owner, target, body, 200), created);
  await link(f, owner, target, { ...body, x: body.x + 1 }, 409, 'synced_copy_request_changed');
  await link(f, owner, source, requestLink(target, { id: created.copyId }, sourceWriter.scope), 409, 'synced_copy_source_unavailable');
  const targetScene = await f.call(targetOnly, pathOf(target));
  assert.equal(targetScene.board.hasSyncedCopies, true);
  assert.equal(targetScene.revision, created.revision);
  assert.deepEqual(targetScene.objects.map(object => [object.id, object.type, object.text]), [[created.copyId, 'rect', 'Copie liée']]);
  assertNeutral(targetScene, source, original);
  assert.deepEqual(await f.call(both, copiesOf(target)), { copies: [project(created.copyId, source, original)] });
  assert.deepEqual(await f.call(targetOnly, copiesOf(target)), { copies: [{ id: created.copyId }] });

  const { version } = await f.call(owner, `${pathOf(target)}/versions`, { method: 'POST', body: { name: 'Version de synthèse' }, status: 201 });
  const preview = await f.call(owner, `${pathOf(target)}/versions/${version.id}`);
  assert.deepEqual(preview.objects, targetScene.objects);
  assertNeutral(preview, source, original);

  await commit(targetWriter, { kind: 'update', objectId: created.copyId,
    patch: { text: 'Écrasement impossible', x: body.x + 99 } }, 'synced_copy_read_only');
  await commit(targetWriter, { kind: 'update', objectId: created.copyId, patch: { fill: '#112233' } }, 'synced_copy_read_only');
  const afterRejected = await f.call(owner, pathOf(target));
  assert.equal(afterRejected.revision, created.revision);
  assert.deepEqual(afterRejected.objects, targetScene.objects);
  const moved = await commit(targetWriter, { kind: 'update', objectId: created.copyId, patch: { x: body.x + 45, y: body.y + 11 } });
  assert.equal(moved.revision, created.revision + 1);

  const patch = { text: 'Original révisé en direct.', fill: '#f0dcf8', opacity: 0.6 };
  await commit(sourceWriter, { kind: 'update', objectId: original.id, patch });
  const changed = { ...original, ...patch };
  assert.deepEqual(await f.call(both, copiesOf(target)), { copies: [project(created.copyId, source, changed)] });
  assert.deepEqual(await f.call(targetOnly, copiesOf(target)), { copies: [{ id: created.copyId }] });
  assert.equal((await f.call(both, pathOf(target))).revision, moved.revision);
  for (const reader of [allowed, redacted]) {
    await drain(reader);
    assertNeutral(reader.frames, source, original);
    assertNeutral(reader.frames, source, changed);
  }

  await f.call(owner, `${pathOf(source)}/share?email=${encodeURIComponent(both.email)}`, { method: 'DELETE' });
  await f.call(both, pathOf(source), { status: 404 });
  assert.deepEqual(await f.call(both, copiesOf(target)), { copies: [{ id: created.copyId }] });
  await f.restart({ legacyScope: { boardId: target.id, userId: owner.id } });
  assert.deepEqual(await f.call(both, copiesOf(target)), { copies: [{ id: created.copyId }] });
  assert.deepEqual(await f.call(owner, copiesOf(target)), { copies: [project(created.copyId, source, changed)] });
  const { draftScope: migratedScope } = await f.call(owner, pathOf(target));
  assert.match(migratedScope, /^[a-f\d]{32}$/u);
  assert.notEqual(migratedScope, body.draftScope);
  await link(f, owner, target, body, 403, 'write_scope_changed');
  const migratedRequest = { ...body, draftScope: migratedScope };
  assert.deepEqual(await link(f, owner, target, migratedRequest, 200), created);
  assert.equal((await f.call(owner, pathOf(target))).revision, moved.revision);

  await f.share(owner, both, source, 'viewer');
  assert.deepEqual(await f.call(both, copiesOf(target)), { copies: [project(created.copyId, source, changed)] });
  sourceWriter = await f.observe(owner, source);
  targetWriter = await f.observe(owner, target);
  assert.equal(targetWriter.scope, migratedScope);
  await commit(sourceWriter, { kind: 'delete', objectId: original.id });
  assert.deepEqual(await f.call(both, copiesOf(target)), { copies: [{ id: created.copyId }] });
  await link(f, owner, target, requestLink(source, original, targetWriter.scope), 409, 'synced_copy_source_unavailable');
  const replacement = note('Un nouvel objet portant le même identifiant.', original.id);
  await commit(sourceWriter, { kind: 'create', object: replacement });
  assert.deepEqual(await f.call(owner, copiesOf(target)), { copies: [{ id: created.copyId }] });
  assert.deepEqual(await f.call(both, copiesOf(target)), { copies: [{ id: created.copyId }] });

  await commit(targetWriter, { kind: 'delete', objectId: created.copyId });
  assert.deepEqual(await f.call(owner, copiesOf(target)), { copies: [] });
  const local = { id: created.copyId, type: 'rect', text: 'Forme locale indépendante', x: 40, y: 60, w: 100, h: 80 };
  await commit(targetWriter, { kind: 'create', object: local });
  assert.deepEqual(await link(f, owner, target, migratedRequest, 200), created);
  assert.deepEqual(await f.call(both, copiesOf(target)), { copies: [] });
  assert.deepEqual((await f.call(both, pathOf(target))).objects, [local]);
});

test('linking respects both write scopes, workspace boundaries and the current source replication rule', { timeout: 18_000 }, async t => {
  const f = await fixture(t);
  const [owner, editor] = await Promise.all(['Direction de recette', 'Éditeur de recette'].map(f.actor));
  const personal = await f.board(owner, 'Source personnelle');
  const otherPersonal = await f.board(editor, 'Cible personnelle d’un autre propriétaire');
  await f.share(editor, owner, otherPersonal, 'editor');
  const privateSource = note('Note synthétique personnelle.');
  await commit(await f.observe(owner, personal), { kind: 'create', object: privateSource });
  const { draftScope: otherScope } = await f.call(owner, pathOf(otherPersonal));
  assert.ok(otherScope);
  await link(f, owner, otherPersonal, requestLink(personal, privateSource, otherScope), 404, 'synced_copy_source_unavailable');

  const { organization } = await f.call(owner, '/api/organizations', { method: 'POST', body: { name: 'Organisation de recette' }, status: 201 });
  const orgPath = `/api/organizations/${organization.id}`;
  const { token } = await f.call(owner, `${orgPath}/invites`, { method: 'POST', status: 201 });
  await f.call(editor, '/api/organization-invites/redeem', { method: 'POST', body: { token } });
  const { space } = await f.call(owner, `${orgPath}/spaces`, { method: 'POST', body: { name: 'Espace de recette' }, status: 201 });
  await f.call(owner, `/api/spaces/${space.id}/members/${editor.id}`, { method: 'PUT', body: { role: 'editor' } });

  const label = { id: 'interne', name: 'Interne', description: '', color: 'teal', guidelineUrl: null };
  async function publish(expectedVersion, restrictReplication) {
    const catalog = { labels: [{ ...label, restrictReplication }], defaultId: label.id };
    const { state: draft } = await f.call(owner, `${orgPath}/classification`, { method: 'PUT', body: { expectedVersion, catalog } });
    const { state } = await f.call(owner, `${orgPath}/classification/publish`, { method: 'POST', body: { expectedVersion: draft.version } });
    return state.version;
  }
  const version = await publish(0, false);
  const source = await f.board(owner, 'Source de l’organisation', space.id);
  const target = await f.board(editor, 'Cible de l’organisation', space.id);
  const restricted = note('Note synthétique de l’organisation.');
  await commit(await f.observe(owner, source), { kind: 'create', object: restricted });
  const { draftScope: targetScope } = await f.call(editor, pathOf(target));
  assert.ok(targetScope);
  await link(f, editor, target, requestLink(personal, privateSource, targetScope), 404, 'board_not_found');
  await f.share(owner, editor, personal, 'editor');
  await link(f, editor, target, requestLink(personal, privateSource, targetScope), 404, 'synced_copy_source_unavailable');

  const created = await link(f, editor, target, requestLink(source, restricted, targetScope));
  assert.deepEqual(await f.call(editor, copiesOf(target)), { copies: [project(created.copyId, source, restricted)] });
  await publish(version, true);
  await link(f, editor, target, requestLink(source, restricted, targetScope), 403, 'board_replication_restricted');
  assert.deepEqual(await f.call(editor, copiesOf(target)), { copies: [{ id: created.copyId }] });

  await f.share(editor, owner, target, 'editor');
  assert.deepEqual(await f.call(owner, copiesOf(target)), { copies: [project(created.copyId, source, restricted)] });
  assert.equal((await f.call(editor, pathOf(target))).revision, created.revision);

  const legacyOriginal = note('Note issue d’une archive portable.', 'note-portable');
  const { board: imported } = await f.call(owner, '/api/boards/import', {
    method: 'POST', body: { name: 'Tableau portable de recette', objects: [legacyOriginal] }, status: 201,
  });
  const { draftScope: importedScope } = await f.call(owner, pathOf(imported));
  const localCopy = await link(f, owner, imported, requestLink(imported, legacyOriginal, importedScope));
  assert.deepEqual(await f.call(owner, copiesOf(imported)), { copies: [project(localCopy.copyId, imported, legacyOriginal)] });
});
