import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const pathOf = board => `/api/boards/${board.id}`;
const copiesOf = board => `${pathOf(board)}/synced-copies`;
const note = (text, id = randomUUID()) => ({ id, type: 'sticky', text, x: 40, y: 60, w: 180, h: 100 });

async function fixture(t) {
  const database = await temporaryDatabase();
  const launch = () => startServer(database.path, { secureCookies: false, staticDir: null });
  const sockets = [];
  let service;
  async function stop() {
    try { await Promise.all(sockets.splice(0).map(live => live.close())); }
    finally { await service?.close(); service = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  service = await launch();

  function exchange(actor, path, { method = 'GET', pin = actor?.id, tag, body } = {}) {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const outgoing = request(service.url + path, {
        method, signal: AbortSignal.timeout(5_000), headers: {
          ...(actor && { Cookie: actor.cookie }), ...(pin && { 'X-Canevif-Account': pin }),
          ...(tag && { 'If-None-Match': tag }), ...(method !== 'GET' && { Origin: service.url }),
          ...(payload !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }),
        },
      }, response => {
        const chunks = [];
        response.on('error', reject);
        response.on('data', chunk => chunks.push(chunk));
        response.on('end', () => {
          try {
            const bytes = Buffer.concat(chunks);
            resolve({ status: response.statusCode, tag: response.headers.etag, noStore: response.headers['cache-control'],
              bytes: bytes.length, body: bytes.length ? JSON.parse(bytes.toString('utf8')) : undefined });
          } catch (error) {
            reject(error);
          }
        });
      });
      outgoing.on('error', reject);
      outgoing.end(payload);
    });
  }

  async function call(actor, path, { status = 200, ...options } = {}) {
    const response = await exchange(actor, path, options);
    assert.equal(response.status, status, `${options.method ?? 'GET'} ${path} ${response.body?.code ?? ''}`);
    assert.equal(response.noStore, 'no-store');
    return response;
  }

  async function create(actor, name, spaceId) {
    const { body: { board } } = await call(actor, '/api/boards', { method: 'POST', body: { name, spaceId }, status: 201 });
    return board;
  }

  function share(owner, member, board, role) {
    return call(owner, `${pathOf(board)}/share`, { method: 'POST', body: { email: member.email, role } });
  }

  function revoke(owner, member, board) {
    return call(owner, `${pathOf(board)}/share?email=${encodeURIComponent(member.email)}`, { method: 'DELETE' });
  }

  async function writer(owner, board) {
    const live = connectBoard(service.url, board.id, owner.cookie);
    sockets.push(live);
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    const { draftScope } = snapshot;
    assert.ok(draftScope);
    return async fields => {
      const op = { id: randomUUID(), ...fields };
      live.send({ type: 'op', op, draftScope });
      const result = await live.next(event => event.op?.id === op.id || event.opId === op.id);
      assert.equal(result.type, 'op', result.code);
      return result;
    };
  }

  async function link(actor, target, source, original) {
    const { body: { draftScope } } = await call(actor, pathOf(target));
    const { body } = await call(actor, copiesOf(target), { method: 'POST', status: 201,
      body: { id: randomUUID(), sourceBoardId: source.id, sourceObjectId: original.id, draftScope, x: 330, y: 250 } });
    return body.copyId;
  }

  return { call, create, link, share, revoke, writer, actor: name => account(service.url, name),
    async restart() { await stop(); service = await launch(); } };
}

function assertTag(tag) { assert.match(tag, /^"linked-[a-f0-9]{64}"$/u); }

function projection(copyId, board, original) {
  return { id: copyId, source: { boardId: board.id, objectId: original.id },
    content: { type: original.type, text: original.text } };
}

async function conditional(f, actor, board, tag, ...copies) {
  const response = await f.call(actor, copiesOf(board), { tag });
  assertTag(response.tag);
  assert.deepEqual(response.body, { copies });
  return response;
}

async function unchanged(f, actor, board, tag) {
  const response = await f.call(actor, copiesOf(board), { tag, status: 304 });
  assert.equal(response.tag, tag);
  assert.equal(response.bytes, 0);
  assert.equal(response.body, undefined);
}

test('conditional copy polling pins the current actor and rechecks source, generation and target access', { timeout: 22_000 }, async t => {
  const f = await fixture(t);
  const [owner, both, targetOnly] = await Promise.all(['Propriétaire de recette', 'Lecteur des deux tableaux', 'Lecteur cible'].map(f.actor));
  const source = await f.create(owner, 'Original de recette');
  const target = await f.create(owner, 'Destination de recette');
  await f.share(owner, both, source, 'viewer');
  await f.share(owner, both, target, 'viewer');
  await f.share(owner, targetOnly, target, 'viewer');

  let sourceWrite = await f.writer(owner, source);
  const text = 'A'.repeat(8192);
  const original = note(text);
  await sourceWrite({ kind: 'create', object: original });
  const id = await f.link(owner, target, source, original);
  const oldCopy = projection(id, source, original);
  const visible = await conditional(f, both, target, undefined, oldCopy);
  const neutral = await conditional(f, targetOnly, target, undefined, { id });
  assert.ok(visible.bytes > 8192);
  assert.notEqual(visible.tag, neutral.tag);
  await unchanged(f, both, target, visible.tag);
  await unchanged(f, targetOnly, target, neutral.tag);
  const otherTag = await conditional(f, targetOnly, target, visible.tag, { id });
  assert.equal(otherTag.tag, neutral.tag);
  await f.share(owner, targetOnly, source, 'viewer');
  const samePermissions = await conditional(f, targetOnly, target, visible.tag, oldCopy);
  assert.notEqual(samePermissions.tag, visible.tag);
  await f.revoke(owner, targetOnly, source);
  await unchanged(f, targetOnly, target, neutral.tag);

  for (const tag of ['*', `W/${visible.tag}`, `${visible.tag}, "another"`, [visible.tag, visible.tag]]) {
    const fallback = await conditional(f, both, target, tag, oldCopy);
    assert.equal(fallback.tag, visible.tag);
  }
  for (const pin of [null, targetOnly.id]) {
    const denied = await f.call(both, copiesOf(target), { tag: visible.tag, pin, status: 403 });
    assert.equal(denied.body.code, 'synced_copy_account_changed');
    assert.equal(denied.tag, undefined);
  }

  const changedOriginal = { ...original, text: `B${text.slice(1)}` };
  await sourceWrite({ kind: 'update', objectId: original.id, patch: { text: changedOriginal.text } });
  const changedCopy = projection(id, source, changedOriginal);
  const updated = await conditional(f, both, target, visible.tag, changedCopy);
  assert.notEqual(updated.tag, visible.tag);
  await unchanged(f, targetOnly, target, neutral.tag);

  await f.share(owner, both, source, 'editor');
  const newRole = await conditional(f, both, target, updated.tag, changedCopy);
  assert.notEqual(newRole.tag, updated.tag);
  await unchanged(f, both, target, newRole.tag);
  await f.revoke(owner, both, source);
  const hidden = await conditional(f, both, target, newRole.tag, { id });
  assert.notEqual(hidden.tag, newRole.tag);
  await unchanged(f, both, target, hidden.tag);
  await f.share(owner, both, source, 'viewer');
  const restored = await conditional(f, both, target, hidden.tag, changedCopy);
  assert.notEqual(restored.tag, hidden.tag);

  await f.revoke(owner, targetOnly, target);
  const deniedTarget = await f.call(targetOnly, copiesOf(target), { tag: neutral.tag, status: 404 });
  assert.equal(deniedTarget.body.code, 'board_not_found');
  assert.equal(deniedTarget.tag, undefined);

  await f.restart();
  const restarted = await conditional(f, both, target, restored.tag, changedCopy);
  assert.notEqual(restarted.tag, restored.tag);
  await unchanged(f, both, target, restarted.tag);

  sourceWrite = await f.writer(owner, source);
  await sourceWrite({ kind: 'delete', objectId: original.id });
  const deleted = await conditional(f, both, target, restarted.tag, { id });
  assert.notEqual(deleted.tag, restarted.tag);
  await sourceWrite({ kind: 'create', object: note('Nouvelle génération de recette', original.id) });
  await unchanged(f, both, target, deleted.tag);
  await (await f.writer(owner, target))({ kind: 'delete', objectId: id });
  const empty = await conditional(f, both, target, deleted.tag);
  assert.notEqual(empty.tag, deleted.tag);
  await unchanged(f, both, target, empty.tag);
});

test('publishing the source replication guard invalidates a reader conditional even though source reading remains allowed', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const [owner, reader] = await Promise.all(['Direction de recette', 'Lecteur de recette'].map(f.actor));
  const { body: { organization } } = await f.call(owner, '/api/organizations', {
    method: 'POST', body: { name: 'Organisation de recette' }, status: 201,
  });
  const org = `/api/organizations/${organization.id}`;
  const { body: { token } } = await f.call(owner, `${org}/invites`, { method: 'POST', status: 201 });
  await f.call(reader, '/api/organization-invites/redeem', { method: 'POST', body: { token } });
  const { body: { space } } = await f.call(owner, `${org}/spaces`, { method: 'POST', body: { name: 'Espace de recette' }, status: 201 });
  await f.call(owner, `/api/spaces/${space.id}/members/${reader.id}`, { method: 'PUT', body: { role: 'viewer' } });

  const label = { id: 'interne', name: 'Interne', description: '', color: 'teal', guidelineUrl: null };
  const classification = `${org}/classification`;
  async function draft(expectedVersion, restrictReplication) {
    const catalog = { labels: [{ ...label, restrictReplication }], defaultId: label.id };
    const { body: { state } } = await f.call(owner, classification, { method: 'PUT', body: { expectedVersion, catalog } });
    return state.version;
  }
  async function publish(expectedVersion) {
    const { body: { state } } = await f.call(owner, `${classification}/publish`, { method: 'POST', body: { expectedVersion } });
    return state.version;
  }

  const version = await publish(await draft(0, false));
  const source = await f.create(owner, 'Source organisationnelle', space.id);
  const target = await f.create(owner, 'Cible organisationnelle', space.id);
  const original = note('Note synthétique protégée par la politique publiée.');
  const write = await f.writer(owner, source);
  await write({ kind: 'create', object: original });
  const id = await f.link(owner, target, source, original);
  const readableCopy = projection(id, source, original);
  const allowed = await conditional(f, reader, target, undefined, readableCopy);
  const ownerProjection = await conditional(f, owner, target, undefined, readableCopy);
  assert.notEqual(allowed.tag, ownerProjection.tag);

  const unpublished = await draft(version, true);
  await unchanged(f, reader, target, allowed.tag);
  await publish(unpublished);
  assert.equal((await f.call(reader, pathOf(source))).body.board.role, 'viewer');
  const protectedCopy = await conditional(f, reader, target, allowed.tag, { id });
  assert.notEqual(protectedCopy.tag, allowed.tag);
  await unchanged(f, reader, target, protectedCopy.tag);
  await write({ kind: 'update', objectId: original.id, patch: { text: 'Modification synthétique après publication.' } });
  await unchanged(f, reader, target, protectedCopy.tag);
  const ownerChange = await conditional(f, owner, target, ownerProjection.tag,
    projection(id, source, { ...original, text: 'Modification synthétique après publication.' }));
  assert.notEqual(ownerChange.tag, ownerProjection.tag);
});
