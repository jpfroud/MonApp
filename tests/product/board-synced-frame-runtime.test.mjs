import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const table = specifier === './table' && context.parentURL?.endsWith('/src/board-text-csv.ts');
    return nextResolve(table ? './table.ts' : specifier, context);
  },
});
const { boardTextCsv } = await import('../../src/board-text-csv.ts');
hook.deregister();

const boardPath = board => `/api/boards/${board.id}`;
const copiesPath = board => `${boardPath(board)}/synced-copies`;
const optedIn = { mode: 'compact', frames: '1' };
const validator = /^"linked-[0-9a-f]{64}"$/u;
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5R2LQAAAAASUVORK5CYII=';

function object(type, text, fields = {}) {
  return { id: randomUUID(), type, text, x: 150, y: 245, w: 80, h: 60, ...fields };
}

function callHttp(url, actor, path, { method = 'GET', body, mode, frames, tag, pin = actor.id } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest(url + path, { method, signal: AbortSignal.timeout(6_000), headers: {
      Cookie: actor.cookie, 'X-MonApp-Account': pin, ...(method !== 'GET' && { Origin: url }),
      ...(mode !== undefined && { 'X-MonApp-Projection': mode }),
      ...(frames !== undefined && { 'X-MonApp-Frame-Projection': frames }), ...(tag && { 'If-None-Match': tag }),
      ...(payload !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }),
    } }, response => {
      const chunks = [];
      response.on('error', reject);
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        try {
          const bytes = Buffer.concat(chunks);
          resolve({ status: response.statusCode, headers: response.headers, bytes: bytes.length,
            data: bytes.length ? JSON.parse(bytes.toString('utf8')) : undefined });
        } catch (error) {
          reject(error);
        }
      });
    });
    outgoing.on('error', reject);
    outgoing.end(payload);
  });
}

async function fixture(t) {
  const database = await temporaryDatabase();
  let service;
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally {
      try { await service?.close(); }
      finally { await database.close(); }
    }
  });
  service = await startServer(database.path, { staticDir: null, secureCookies: false });

  async function call(actor, path, { status = 200, code, ...options } = {}) {
    const response = await callHttp(service.url, actor, path, options);
    assert.equal(response.status, status, `${options.method ?? 'GET'} ${path} ${response.data?.code ?? ''}`);
    assert.equal(response.headers['cache-control'], 'no-store');
    if (code) assert.equal(response.data?.code, code);
    return { data: response.data, tag: response.headers.etag, bytes: response.bytes,
      vary: response.headers.vary?.toLowerCase().split(',').map(value => value.trim()) };
  }

  async function importBoard(owner, name, objects) {
    const { data: { board } } = await call(owner, '/api/boards/import', { method: 'POST', body: { name, objects }, status: 201 });
    return board;
  }

  async function observe(owner, board) {
    const live = connectBoard(service.url, board.id, owner.cookie);
    sockets.push(live);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    return { live, snapshot };
  }

  const share = (owner, member, board) => call(owner, `${boardPath(board)}/share`, { method: 'POST', body: { email: member.email, role: 'viewer' } });
  const revoke = (owner, member, board) => call(owner, `${boardPath(board)}/share?email=${encodeURIComponent(member.email)}`, { method: 'DELETE' });
  return { call, importBoard, observe, share, revoke, actor: name => account(service.url, name) };
}

async function commit({ live, snapshot }, operation, code) {
  assert.ok(snapshot.draftScope);
  const op = { id: randomUUID(), ...operation };
  live.send({ type: 'op', draftScope: snapshot.draftScope, op });
  const event = await live.next(message => message.op?.id === op.id || message.opId === op.id);
  assert.equal(event.type, code ? 'error' : 'op', event.code);
  if (code) assert.equal(event.code, code);
  return event;
}

function attach(writer, object, frameParentId) {
  const expectedFrameLayout = { x: object.x, y: object.y, parentId: object.frameParentId ?? null };
  return commit(writer, { kind: 'update', objectId: object.id, patch: { frameParentId }, expectedFrameLayout });
}

async function link(f, owner, target, source, original, draftScope, x = 100, y = 200) {
  const { data } = await f.call(owner, copiesPath(target), { method: 'POST', status: 201,
    body: { id: randomUUID(), sourceBoardId: source.id, sourceObjectId: original.id, draftScope, x, y } });
  return data.copyId;
}

function scalar(node) {
  const { type, text, fill, textColor, opacity, fontSize } = node;
  return { type, text, ...(fill !== undefined && { fill }), ...(textColor !== undefined && { textColor }),
    ...(opacity !== undefined && { opacity }), ...(fontSize !== undefined && { fontSize }) };
}

function material(board, node, content = scalar(node)) { return { source: { boardId: board.id, objectId: node.id }, content }; }

function frameMaterial(board, root, objects) {
  const local = ({ x, y, w, h, ...node }) => ({ ...scalar(node), x: x - root.x, y: y - root.y, w, h });
  return material(board, root, { ...scalar(root), framePreview: { width: root.w, height: root.h, objects: objects.map(local) } });
}

function assertNeutral(value, privateValues) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  for (const fragment of privateValues) assert.ok(!text.includes(fragment), 'La destination contient une valeur de l’original.');
}

async function unchanged(f, actor, board, tag) {
  const match = await f.call(actor, copiesPath(board), { ...optedIn, tag, status: 304 });
  assert.equal(match.tag, tag);
  assert.equal(match.bytes, 0);
  assert.equal(match.data, undefined);
  assert.deepEqual(match.vary, ['x-monapp-projection', 'x-monapp-frame-projection']);
}

test('frame previews are negotiated, local and conditional over the currently visible explicit branch', { timeout: 24_000 }, async t => {
  const f = await fixture(t);
  const [owner, reader, targetOnly] = await Promise.all(['Noa Propriétaire', 'Lou Deux tableaux', 'Camille Destination'].map(f.actor));
  const root = object('frame', 'Cadre privé Opale', { x: 100, y: 200, w: 600, h: 400, fill: '#f2f4e6' });
  const nested = object('frame', 'Sous-cadre privé Opale', { x: 110, y: 215, w: 300, h: 180, layer: 50, frameParentId: root.id });
  const sibling = object('frame', 'Autre cadre', { x: 1_000, y: 200, w: 300, h: 400 });
  const groupId = randomUUID();
  const first = object('sticky', 'Note du sous-cadre', { frameParentId: nested.id, layer: -10, groupId,
    linkUrl: 'https://example.test/prive-opale', fill: '#fce5b6', fontSize: 23 });
  const second = object('rect', 'Forme de la branche', { id: 'fixture-zzz-forme', frameParentId: root.id, layer: 2, textColor: '#2b3040' });
  const partial = object('ellipse', 'Bord partiellement dans le cadre', { id: 'fixture-aaa-bord', x: 90, w: 24, layer: 2, frameParentId: root.id });
  const outside = object('sticky', 'Enfant géométriquement hors cadre', { x: 710, frameParentId: root.id });
  const unattached = object('sticky', 'Membre du groupe sans rattachement', { groupId });
  const image = object('image', 'Légende média privée', { url: pixel, frameParentId: root.id });
  const scalarSource = object('text', 'Texte de secours');
  const laterAttached = object('sticky', 'Note rattachée après lecture', { layer: 3, opacity: 0.8 });
  const source = await f.importBoard(owner, 'Source confidentielle Opale', [root, nested, sibling, first, second, partial, outside, unattached, image, scalarSource, laterAttached]);
  const target = await f.importBoard(owner, 'Synthèse neutre', []);
  await Promise.all([f.share(owner, reader, source), f.share(owner, reader, target), f.share(owner, targetOnly, target)]);
  const [sourceWriter, targetObserver] = await Promise.all([f.observe(owner, source), f.observe(targetOnly, target)]);
  const sourceCopyId = await link(f, owner, source, source, scalarSource, sourceWriter.snapshot.draftScope, 140, 230);
  await attach(sourceWriter, { id: sourceCopyId, x: 140, y: 230 }, root.id);
  const { data: { draftScope } } = await f.call(owner, boardPath(target));
  const frameId = await link(f, owner, target, source, root, draftScope);
  const scalarId = await link(f, owner, target, source, scalarSource, draftScope);
  const duplicateFrameId = await link(f, owner, target, source, root, draftScope);
  const placements = [frameId, scalarId, duplicateFrameId];
  const unknown = placements.map(id => ({ id }));
  const scalarMaterial = material(source, scalarSource);
  const legacyBody = { copies: [{ id: frameId }, { id: scalarId, ...scalarMaterial }, { id: duplicateFrameId }] };
  const oldCompact = { copies: [{ id: frameId }, { id: scalarId, material: 0 }, { id: duplicateFrameId }], materials: [scalarMaterial] };
  const full = (nodes) => ({ copies: [{ id: frameId, material: 0 }, { id: scalarId, material: 1 }, { id: duplicateFrameId, material: 0 }],
    materials: [frameMaterial(source, root, nodes), scalarMaterial] });

  const read = (actor, options) => f.call(actor, copiesPath(target), options);
  const [legacy, ordinary, admitted, denied] = await Promise.all([
    read(reader), read(reader, { mode: 'compact' }), read(reader, optedIn), read(targetOnly, optedIn),
  ]);
  assert.deepEqual(legacy.data, legacyBody);
  assert.deepEqual(ordinary.data, oldCompact);
  assert.deepEqual(admitted.data, full([nested, first, second, partial]));
  assert.deepEqual(denied.data, { copies: unknown, materials: [] });
  assert.deepEqual(legacy.vary, ['x-monapp-projection']);
  assert.deepEqual(admitted.vary, ['x-monapp-projection', 'x-monapp-frame-projection']);
  for (const result of [legacy, ordinary, admitted, denied]) assert.match(result.tag, validator);
  assert.equal(new Set([legacy.tag, ordinary.tag, admitted.tag, denied.tag]).size, 4);
  await unchanged(f, reader, target, admitted.tag);
  assert.deepEqual((await read(reader, { ...optedIn, tag: ordinary.tag })).data, admitted.data);
  assert.deepEqual((await read(reader, { mode: 'compact', tag: admitted.tag })).data, oldCompact);

  for (const variant of [{ frames: '1' }, { mode: 'compact', frames: '0' }, { mode: 'compact', frames: ['1', '1'] },
    { mode: 'compact', frames: '1, 1' }]) {
    await read(reader, { ...variant, tag: admitted.tag, status: 400, code: 'invalid_request' });
  }
  await read(reader, { ...optedIn, pin: targetOnly.id, tag: admitted.tag, status: 403, code: 'synced_copy_account_changed' });

  await attach(sourceWriter, laterAttached, root.id);
  const renamed = { ...first, x: first.x + 11, text: 'Note Opale révisée' };
  await commit(sourceWriter, { kind: 'update', objectId: first.id, patch: { x: renamed.x, text: renamed.text } });
  await attach(sourceWriter, partial, sibling.id);
  const updated = await read(reader, { ...optedIn, tag: admitted.tag });
  assert.notEqual(updated.tag, admitted.tag);
  assert.deepEqual(updated.data, full([nested, renamed, second, laterAttached]));
  await unchanged(f, reader, target, updated.tag);
  await unchanged(f, targetOnly, target, denied.tag);

  const targetSnapshot = (await f.call(owner, boardPath(target))).data;
  assert.equal(targetSnapshot.revision, placements.length);
  assert.deepEqual(targetSnapshot.objects.map(({ id, type, text }) => ({ id, type, text })),
    placements.map(id => ({ id, type: 'rect', text: 'Copie liée' })));
  const { data: { version } } = await f.call(owner, `${boardPath(target)}/versions`, {
    method: 'POST', body: { name: 'Copie portable de la synthèse' }, status: 201,
  });
  const { data: versionView } = await f.call(owner, `${boardPath(target)}/versions/${version.id}`);
  assert.deepEqual(versionView.objects, targetSnapshot.objects);
  const csv = boardTextCsv(targetSnapshot.objects);
  assert.equal(csv.match(/"Copie liée"/gu)?.length, placements.length);
  for (const value of [targetSnapshot, versionView, csv]) {
    assertNeutral(value, [source.id, root.id, root.text, nested.id, nested.text, first.id, first.text, renamed.text, scalarSource.text]);
  }
  for (const id of placements) {
    const event = await targetObserver.live.next(item => item.type === 'op' && item.op.object?.id === id);
    assert.equal(event.op.object.text, 'Copie liée');
    assertNeutral(event, [source.id, root.id, root.text, renamed.text]);
  }

  await f.revoke(owner, reader, source);
  const revoked = await read(reader, { ...optedIn, tag: updated.tag });
  assert.notEqual(revoked.tag, updated.tag);
  assert.deepEqual(revoked.data, { copies: unknown, materials: [] });
  await unchanged(f, reader, target, revoked.tag);
});

test('oversized branches keep their frame shell and distinct preview origins share a bounded budget', { timeout: 26_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.actor('Noa Limites des cadres');
  const roots = Array.from({ length: 9 }, (_, index) => object('frame', `Aperçu ${index}`, { x: index * 1_000, y: 0, w: 600, h: 500 }));
  const branchSizes = [16, 15, 15, 15, 15, 15, 199, 1, 1];
  const branches = roots.map((root, index) => Array.from({ length: branchSizes[index] }, (_, child) =>
    object('sticky', index <= 5 ? 'A'.repeat(8192) : `Note ${child}`, { x: root.x + 10, y: 10, frameParentId: root.id })));
  const source = await f.importBoard(owner, 'Source des limites', roots.flatMap((root, index) => [root, ...branches[index]]));
  const target = await f.importBoard(owner, 'Cible des limites', []);
  const { data: { draftScope } } = await f.call(owner, boardPath(target));
  const placementOrder = [0, 1, 1, 2, 3, 4, 5, 6, 7, 8];
  const placements = [];
  for (const index of placementOrder) placements.push(await link(f, owner, target, source, roots[index], draftScope));
  const result = await f.call(owner, copiesPath(target), optedIn);
  assert.match(result.tag, validator);
  assert.deepEqual(result.data.copies, placements.map((id, index) => ({ id, material: placementOrder[index] })));
  assert.equal(result.data.materials.length, roots.length);
  const previews = result.data.materials.map(({ source: origin, content }, index) => {
    assert.deepEqual(origin, { boardId: source.id, objectId: roots[index].id });
    assert.deepEqual([content.type, content.text], ['frame', roots[index].text]);
    assert.deepEqual([content.framePreview.width, content.framePreview.height], [roots[index].w, roots[index].h]);
    return content.framePreview;
  });
  for (const omitted of [0, 5, 8]) assert.deepEqual(previews[omitted], { width: 600, height: 500 });
  assert.deepEqual(previews.map(preview => preview.objects?.length ?? null), [null, 15, 15, 15, 15, null, 199, 1, null]);
  const large = previews[1].objects;
  assert.equal(large[0].text.length, 8192);
  const serialized = objects => Buffer.byteLength(JSON.stringify(objects));
  const largestAccepted = serialized(large);
  assert.ok(largestAccepted <= 128 * 1024);
  assert.ok(serialized([...large, large[0]]) > 128 * 1024);
  const total = previews.reduce((bytes, preview) => bytes + (preview.objects ? serialized(preview.objects) : 0), 0);
  assert.ok(total <= 512 * 1024 && total + largestAccepted > 512 * 1024);
  t.diagnostic(`Aperçus admis ${total} octets sur un budget de ${512 * 1024}`);

  const writer = await f.observe(owner, source);
  const extra = object('sticky', 'Deux-centième descendant', { x: roots[6].x + 10, y: 10, frameParentId: roots[6].id });
  await commit(writer, { kind: 'create', object: extra }, 'frame_hierarchy_limit');
  await unchanged(f, owner, target, result.tag);
});
