import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { frameHierarchyLimits } from '../../server/frame-hierarchy.mjs';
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

function callHttp(url, actor, path, { method = 'GET', body, mode, frames, rich, tag, pin = actor.id } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest(url + path, { method, signal: AbortSignal.timeout(6_000), headers: {
      'X-Canevif-Language': 'fr', Cookie: actor.cookie, 'X-Canevif-Account': pin, ...(method !== 'GET' && { Origin: url }),
      ...(mode !== undefined && { 'X-Canevif-Projection': mode }),
      ...(frames !== undefined && { 'X-Canevif-Frame-Projection': frames }), ...(tag && { 'If-None-Match': tag }),
      ...(rich !== undefined && { 'X-Canevif-Synced-Text-Formats': rich }),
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
      rich: response.headers['x-canevif-synced-text-formats'],
      vary: response.headers.vary?.toLowerCase().split(',').map(value => value.trim()) };
  }

  async function importBoard(owner, name, objects) {
    const { data: { board } } = await call(owner, '/api/boards/import', { method: 'POST', body: { name, objects }, status: 201 });
    return board;
  }

  async function observe(owner, board, capabilities = []) {
    const live = connectBoard(service.url, board.id, owner.cookie, [['account', owner.id], ...capabilities.map(name => [name, '1'])]);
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
  assert.deepEqual(match.vary, ['x-canevif-projection', 'x-canevif-frame-projection', 'x-canevif-synced-text-formats', 'x-canevif-text-highlights']);
}

test('frame previews are negotiated, local and conditional over the currently visible explicit branch', { timeout: 24_000 }, async t => {
  const f = await fixture(t);
  const [owner, reader, targetOnly] = await Promise.all(['Noa Propriétaire', 'Lou Deux tableaux', 'Camille Destination'].map(f.actor));
  const root = object('frame', 'Zone privé Opale', { x: 100, y: 200, w: 600, h: 400, fill: '#f2f4e6' });
  const nested = object('frame', 'Sous-zone privé Opale', { x: 110, y: 215, w: 300, h: 180, layer: 50, frameParentId: root.id });
  const sibling = object('frame', 'Autre zone', { x: 1_000, y: 200, w: 300, h: 400 });
  const groupId = randomUUID();
  const first = object('sticky', 'Note de la sous-zone', { frameParentId: nested.id, layer: -10, groupId,
    linkUrl: 'https://example.test/prive-opale', fill: '#fce5b6', fontSize: 23 });
  const second = object('rect', 'Forme de la branche', { id: 'fixture-zzz-forme', frameParentId: root.id, layer: 2, textColor: '#2b3040' });
  const partial = object('ellipse', 'Bord partiellement dans la zone', { id: 'fixture-aaa-bord', x: 90, w: 24, layer: 2, frameParentId: root.id });
  const outside = object('sticky', 'Enfant géométriquement hors zone', { x: 710, frameParentId: root.id });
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
  assert.deepEqual(legacy.vary, ['x-canevif-projection']);
  assert.deepEqual(admitted.vary, ['x-canevif-projection', 'x-canevif-frame-projection', 'x-canevif-synced-text-formats', 'x-canevif-text-highlights']);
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
  const owner = await f.actor('Noa Limites des zones');
  const roots = Array.from({ length: 9 }, (_, index) => object('frame', `Aperçu ${index}`, { x: index * 1_000, y: 0, w: 600, h: 500 }));
  const branchSizes = [16, 15, 15, 15, 15, 15, 199, 1, 1];
  const branches = roots.map((root, index) => Array.from({ length: branchSizes[index] }, (_, child) =>
    object('sticky', index <= 5 ? 'A'.repeat(8192) : `Note ${child}`, { x: root.x + 10, y: 10, frameParentId: root.id })));
  const full = object('frame', 'Zone pleine', { x: 20_000, y: 0, w: 600, h: 500 });
  const crowd = Array.from({ length: frameHierarchyLimits.members - 1 }, (_, index) =>
    object('sticky', `Occupant ${index}`, { x: full.x + 10, y: 10, frameParentId: full.id }));
  const source = await f.importBoard(owner, 'Source des limites', [...roots.flatMap((root, index) => [root, ...branches[index]]), full, ...crowd]);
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
  const extra = object('sticky', 'Descendant de trop', { x: full.x + 10, y: 10, frameParentId: full.id });
  await commit(writer, { kind: 'create', object: extra }, 'frame_hierarchy_limit');
  await unchanged(f, owner, target, result.tag);
});

const richCapabilities = ['richText', 'richTextLists', 'richTextLinks', 'richTextShapeLabels'];
const format = (basis, label) => ({ version: 1, label: { basis, ...label } });

async function writeRichLabel({ live, snapshot }, object, prior, next, observedRevision) {
  const op = { id: randomUUID(), kind: 'update', objectId: object.id, observedRevision,
    expectedText: object.text, expectedTextFormat: prior, textFormat: next, patch: {} };
  live.send({ type: 'op-rich-text', draftScope: snapshot.draftScope, op });
  const event = await live.next(message => message.op?.id === op.id || message.opId === op.id);
  assert.equal(event.type, 'op', event.code);
  assert.deepEqual(event.textFormat, next);
  return event.revision;
}

test('negotiated scalar and frame copies project visible styles and lists under current dual grants', async t => {
  const f = await fixture(t);
  const [owner, reader, targetOnly] = await Promise.all(['Lou original', 'Sam deux accès', 'Noa destination'].map(f.actor));
  const root = object('frame', 'Zone publiée', { x: 100, y: 200, w: 400, h: 300 });
  const shape = object('ellipse', 'Repère public', { frameParentId: root.id, layer: 0 });
  const note = object('sticky', 'Une idée\nAutre idée', { frameParentId: root.id, layer: 10 });
  const outside = object('sticky', 'Note hors champ cachet', { x: 600, frameParentId: root.id });
  const privateDestination = 'https://example.test/fiche-confidentielle';
  const visibleShape = format(shape.text, { runs: [{ start: 0, end: 6, bold: true }] });
  const shapeFormat = format(shape.text, { runs: [{ start: 0, end: 6, bold: true, link: privateDestination },
    { start: 7, end: 13, link: 'https://example.test/autre-fiche' }] });
  const noteFormat = format(note.text, { list: [{ start: 0, kind: 'ordered', depth: 1 }, { start: 9, kind: 'ordered', depth: 1 }] });
  const source = await f.importBoard(owner, 'Source des libellés', [root, shape, note, outside]);
  const target = await f.importBoard(owner, 'Destination neutre', []);
  await Promise.all([f.share(owner, reader, source), f.share(owner, reader, target), f.share(owner, targetOnly, target)]);
  const [sourceAuthor, targetAuthor] = await Promise.all([f.observe(owner, source, richCapabilities), f.observe(owner, target)]);
  const copyShape = await link(f, owner, target, source, shape, targetAuthor.snapshot.draftScope);
  const copyFrame = await link(f, owner, target, source, root, targetAuthor.snapshot.draftScope);
  const read = (actor, options) => f.call(actor, copiesPath(target), options);
  const negotiated = { mode: 'compact', frames: '3', rich: '1' };
  const initial = await read(reader, negotiated);
  assert.equal(initial.rich, '1');
  assert.ok(initial.vary.includes('x-canevif-synced-text-formats'));
  assert.deepEqual(initial.data.copies, [{ id: copyShape, material: 0 }, { id: copyFrame, material: 1 }]);
  assert.equal(initial.data.materials[0].textFormat, undefined);
  const scalarHistory = await read(reader, { mode: 'compact' });

  let revision = await writeRichLabel(sourceAuthor, shape, null, shapeFormat, sourceAuthor.snapshot.revision);
  revision = await writeRichLabel(sourceAuthor, note, null, noteFormat, revision);
  revision = await writeRichLabel(sourceAuthor, outside, null, format(outside.text, { defaults: { underline: true } }), revision);
  const updated = await read(reader, { ...negotiated, tag: initial.tag });
  assert.notEqual(updated.tag, initial.tag);
  assert.deepEqual(updated.data.materials[0].textFormat, visibleShape);
  const preview = updated.data.materials[1].content.framePreview;
  assert.deepEqual(preview.objects.map(child => child.text), [shape.text, note.text]);
  assert.deepEqual(preview.textFormats, [{ index: 0, format: visibleShape }, { index: 1, format: noteFormat }]);
  assertNeutral(updated.data, [shapeFormat.label.runs[1].link, privateDestination, outside.id, outside.text, note.id]);
  await read(reader, { ...negotiated, tag: updated.tag, status: 304 });
  assert.deepEqual((await read(reader, { mode: 'compact' })).data, scalarHistory.data);
  const old = await read(reader, { mode: 'compact', frames: '3', tag: updated.tag });
  assert.equal(old.rich, undefined);
  assert.equal(old.data.materials[0].textFormat, undefined);
  assert.equal(old.data.materials[1].content.framePreview.textFormats, undefined);
  assert.deepEqual(old.data.materials[1].content.framePreview.objects, preview.objects);
  for (const invalid of [{ rich: '1' }, { ...negotiated, rich: '0' }, { ...negotiated, rich: ['1', '1'] }]) {
    await read(reader, { ...invalid, status: 400, code: 'invalid_request' });
  }
  await read(reader, { ...negotiated, pin: targetOnly.id, status: 403, code: 'synced_copy_account_changed' });
  const hidden = { copies: [{ id: copyShape }, { id: copyFrame }], materials: [] };
  assert.deepEqual((await read(targetOnly, { ...negotiated, tag: updated.tag })).data, hidden);
  assertNeutral((await f.call(owner, boardPath(target))).data, [shape.text, note.text, privateDestination, outside.text]);

  const stagePath = `${boardPath(source)}/frame-stages/${root.id}`;
  const { data: { frameRevision } } = await f.call(owner, stagePath);
  const prepared = 'Préparation réservée au propriétaire';
  await f.call(owner, stagePath, { method: 'PUT', body: { draftScope: sourceAuthor.snapshot.draftScope,
    frameRevision, expectedVersion: null, notes: [prepared] } });
  await read(reader, { ...negotiated, tag: updated.tag, status: 304 });
  await writeRichLabel(sourceAuthor, shape, shapeFormat, null, revision);
  const cleared = await read(reader, { ...negotiated, tag: updated.tag });
  assert.equal(cleared.data.materials[0].textFormat, undefined);
  assert.deepEqual(cleared.data.materials[1].content.framePreview.textFormats, [{ index: 1, format: noteFormat }]);
  const workshopPath = `${boardPath(source)}/private-workshop`;
  const { data: { round } } = await f.call(owner, workshopPath, { method: 'POST',
    body: { action: 'start', anonymous: true, allowOthersToClose: false } });
  const draft = 'Brouillon de réflexion non publié';
  await f.call(owner, workshopPath, { method: 'POST', body: { action: 'save-note', roundId: round.id,
    noteId: randomUUID(), text: draft, x: root.x + 30, y: root.y + 30 } });
  assertNeutral((await read(reader, negotiated)).data, [prepared, draft]);
  await f.revoke(owner, reader, source);
  assert.deepEqual((await read(reader, { ...negotiated, tag: cleared.tag })).data, hidden);
  await f.revoke(owner, reader, target);
  await read(reader, { ...negotiated, tag: cleared.tag, status: 404, code: 'board_not_found' });
});

test('the text format budget preserves every already-visible frame child and marks omitted formats', async t => {
  const f = await fixture(t);
  const owner = await f.actor('Lou budgets');
  const root = object('frame', 'Aperçu temporaire', { x: 100, y: 200, w: 400, h: 300 });
  const notes = Array.from({ length: 16 }, (_, index) => object('sticky', `${index}: ${'É'.repeat(3_300)}`, {
    frameParentId: root.id, layer: index,
  }));
  const source = await f.importBoard(owner, 'Source des limites', [root, ...notes]);
  const target = await f.importBoard(owner, 'Destination des limites', []);
  const [writer, targetWriter] = await Promise.all([f.observe(owner, source, richCapabilities), f.observe(owner, target)]);
  await link(f, owner, target, source, root, targetWriter.snapshot.draftScope);
  let revision = writer.snapshot.revision;
  for (const note of notes) {
    revision = await writeRichLabel(writer, note, null, format(note.text, { defaults: { underline: true } }), revision);
  }
  const base = await f.call(owner, copiesPath(target), optedIn);
  const rich = await f.call(owner, copiesPath(target), { ...optedIn, rich: '1' });
  const preview = rich.data.materials[0].content.framePreview;
  assert.deepEqual(preview.objects, base.data.materials[0].content.framePreview.objects);
  assert.equal(preview.objects.length, notes.length);
  assert.equal(rich.data.textFormatsOmitted, true);
  assert.equal(base.data.textFormatsOmitted, undefined);
  assert.ok(preview.textFormats.length > 0 && preview.textFormats.length < notes.length);
  for (const { index, format } of preview.textFormats) assert.equal(preview.objects[index].text, format.label.basis);
  const bytes = Buffer.byteLength(JSON.stringify(preview.objects)) + Buffer.byteLength(`,"textFormats":${JSON.stringify(preview.textFormats)}`);
  assert.ok(bytes <= 128 * 1024);
  await f.call(owner, copiesPath(target), { ...optedIn, rich: '1', tag: rich.tag, status: 304 });
});
