import { sealedName } from '../../server/former-name.mjs';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { on } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { createCanevifServer } from '../../server/index.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://canevif-recette.example.test:8443';
const host = new URL(origin).host;
const parentOrigin = 'https://documents-recette.example.test:9443';
const day = 86_400_000;
const publicApi = id => `/api/embeds/${id}`;
const publicPage = id => `/embed/${id}`;
const managePath = board => `${board}/version-embed`;
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvyoAAAAASUVORK5CYII=';
const frame = (text, x) => ({ id: randomUUID(), type: 'frame', text, x, y: 30, w: 420, h: 270 });

function withEmbedEnvironment(settings, start) {
  const previous = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('CANEVIF_')));
  try {
    for (const key of Object.keys(previous)) delete process.env[key];
    Object.assign(process.env, settings);
    return start();
  } finally {
    for (const key of Object.keys(settings)) delete process.env[key];
    Object.assign(process.env, previous);
  }
}

function call(base, path, { method = 'GET', actor, pin = actor?.id, token, body,
  requestOrigin = method === 'GET' || method === 'HEAD' ? null : origin, requestHost = host, headers = {} } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const fields = { Host: requestHost, ...(requestOrigin && { Origin: requestOrigin }), ...(actor && { Cookie: actor.cookie }),
    ...(pin && { 'X-Canevif-Account': pin }), ...(token && { Authorization: `Bearer ${token}` }),
    ...(payload !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }), ...headers };
  return new Promise((resolve, reject) => {
    const outgoing = request(`${base}${path}`, { method, headers: fields, agent: false, timeout: 5_000 }, incoming => {
      incoming.setEncoding('utf8');
      let raw = '';
      incoming.on('data', chunk => { raw += chunk; });
      incoming.on('error', reject);
      incoming.on('end', () => {
        const contentType = incoming.headers['content-type'] ?? '';
        try {
          resolve({ status: incoming.statusCode, headers: incoming.headers, raw,
            data: raw && contentType.startsWith('application/json') ? JSON.parse(raw) : null });
        } catch { reject(new Error('Une réponse de recette JSON est illisible.')); }
      });
    });
    outgoing.on('error', reject);
    outgoing.on('timeout', () => outgoing.destroy(new Error('Une requête de recette a expiré.')));
    outgoing.end(payload);
  });
}

async function expectStatus(pending, status, code) {
  const result = await pending;
  assert.equal(result.status, status, result.data?.code);
  assert.equal(result.headers['cache-control'], 'no-store');
  if (code) assert.equal(result.data?.code, code);
  return result;
}

function attempt(versionId, options = {}) {
  const token = randomBytes(32).toString('base64url');
  const digest = createHash('sha256').update(`${sealedName}-version-embed\0`).update(token).digest('hex');
  const body = { id: randomUUID(), versionId, parentOrigin, days: 1, digest, ...options };
  return { token, body, id: body.id };
}

async function fixture(t, enabled = true, live = false) {
  const database = await temporaryDatabase();
  const staticDir = join(dirname(database.path), 'pages');
  const sockets = new Set();
  let app;
  let time = Date.now();
  t.after(async () => {
    try {
      for (const socket of sockets) socket.terminate();
      await app?.close();
    } finally { await database.close(); }
  });
  await mkdir(staticDir);
  await Promise.all([
    writeFile(join(staticDir, 'index.html'), '<!doctype html><title>Canevif</title>', 'utf8'),
    writeFile(join(staticDir, 'embed.html'), '<!doctype html><title>Canevif intégré</title>', 'utf8'),
  ]);
  function start(active = enabled, liveActive = live) {
    return withEmbedEnvironment({ CANEVIF_PUBLIC_ORIGIN: origin, ...(active && { CANEVIF_VERSION_EMBEDS: '1' }),
      ...(liveActive && { CANEVIF_LIVE_BOARD_EMBEDS: '1' }) },
      () => startServer(database.path, { secureCookies: true, staticDir, versionOptions: { now: () => time } }));
  }
  app = await start();
  const send = (path, options) => call(app.url, path, options);
  const write = (path, actor, body, method = 'POST') => send(path, { method, actor, body });

  async function register(name) {
    const { data, headers } = await expectStatus(write('/api/auth/register', null, {
      name, email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}`,
    }), 201);
    assert.equal(headers['set-cookie'].length, 1);
    return { ...data.user, cookie: headers['set-cookie'][0].split(';', 1)[0] };
  }
  const owner = await register('Alix Propriétaire');
  async function invite(board, guest, role) {
    const invite = (await expectStatus(write(`${board}/invite`, owner, { role }), 201)).data.token;
    await expectStatus(write('/api/invites/redeem', guest, { token: invite }), 200);
  }
  async function importBoard(objects, options = {}) {
    const { data } = await expectStatus(write('/api/boards/import', owner, {
      name: 'Tableau personnel de recette', objects, ...options,
    }), 201);
    return `/api/boards/${data.board.id}`;
  }
  async function save(board, actor = owner, name = 'Version sélectionnée') {
    return (await expectStatus(write(`${board}/versions`, actor, { name }), 201)).data.version;
  }
  function inspect(read) {
    const db = new DatabaseSync(database.path);
    try { return read(db); } finally { db.close(); }
  }
  function tombstone(id) {
    return inspect(db => db.prepare('SELECT digest IS NULL AS wiped, reason, retired_at FROM board_version_embeds WHERE id = ?').get(id));
  }

  async function editObject(board, objectId, change, expectedFrameLayout) {
    const socket = new WebSocket(`${app.url.replace(/^http/u, 'ws')}${board}/live`, {
      headers: { Host: host, Origin: origin, Cookie: owner.cookie }, handshakeTimeout: 4_000,
    });
    sockets.add(socket);
    socket.on('error', () => {});
    const op = { id: randomUUID(), kind: 'update', objectId, patch: typeof change === 'string' ? { text: change } : change, ...(expectedFrameLayout && { expectedFrameLayout }) };
    try {
      for await (const [raw] of on(socket, 'message', { signal: AbortSignal.timeout(5_000), close: ['close'] })) {
        const event = JSON.parse(String(raw));
        if (event.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', op, draftScope: event.draftScope }));
        if (event.type === 'error' && event.opId === op.id) throw new Error(`Édition de recette refusée (${event.code}).`);
        const changes = event.type === 'ops' ? event.operations : event.type === 'op' ? [event] : [];
        const published = changes.find(change => change.op.id === op.id);
        if (published) return published.revision;
      }
      throw new Error('Le tableau a fermé avant la confirmation de l’édition.');
    } finally {
      socket.terminate();
      sockets.delete(socket);
    }
  }
  return { get url() { return app.url; }, owner, send, write, register, invite, importBoard, save, inspect, tombstone, editObject,
    clock: () => time, advance: duration => { time += duration; },
    async restart(active = enabled, liveActive = live) { await app.close(); app = undefined; app = await start(active, liveActive); },
  };
}

test('version embeds are opt-in and require a canonical HTTPS origin and secure cookies', { timeout: 12_000 }, async t => {
  for (const [settings, secureCookies] of [
    [{ CANEVIF_VERSION_EMBEDS: '1' }, true],
    [{ CANEVIF_VERSION_EMBEDS: '1', CANEVIF_PUBLIC_ORIGIN: origin }, false],
  ]) {
    assert.throws(() => withEmbedEnvironment(settings, () => createCanevifServer({ dbPath: ':memory:', secureCookies })),
      /CANEVIF_VERSION_EMBEDS needs CANEVIF_PUBLIC_ORIGIN/u);
  }
  const f = await fixture(t, false);
  const board = await f.importBoard([frame('Diapositive', 0)]);
  const version = await f.save(board);
  const access = attempt(version.id);
  const full = await expectStatus(f.send(board, { actor: f.owner }), 200);
  assert.equal(full.data.versionEmbeds, undefined);
  await expectStatus(f.send(managePath(board), { actor: f.owner }), 404, 'not_found');
  await expectStatus(f.write(managePath(board), f.owner, access.body), 404, 'not_found');
  const shell = await expectStatus(f.send(publicPage(access.id)), 404);
  assert.equal(shell.headers['x-frame-options'], 'DENY');
  await expectStatus(f.send(publicApi(access.id), { token: access.token }), 404, 'not_found');
});

test('one publication issues a portable frozen snapshot with exact frame headers and no member session', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const [editor, reader, outsider] = await Promise.all(['Éditeur', 'Lecteur', 'Extérieur'].map(name => f.register(name)));
  const first = frame('Ouverture', 0);
  const last = frame('Décision', 460);
  const omitted = frame('Annexe', 920);
  const linkUrl = 'https://exemple-recette.example.test/lien-de-carte';
  const card = { id: randomUUID(), type: 'card', x: 23, y: 57, w: 165, h: 100, text: 'Carte figée', linkUrl };
  const video = { id: randomUUID(), type: 'video', x: 160, y: 89, w: 165, h: 100, text: 'À relire', attachmentId: null };
  const image = { id: randomUUID(), type: 'image', x: 64, y: 80, w: 60, h: 60, url: pixel };
  const externalImage = { ...image, id: randomUUID(), x: 140 };
  const board = await f.importBoard([first, last, omitted, card, video, image, externalImage], {
    background: 'night', presentationSequence: [
      { id: last.id, omitted: false }, { id: omitted.id, omitted: true }, { id: first.id, omitted: false },
    ],
  });
  const managed = managePath(board);
  await Promise.all([f.invite(board, editor, 'editor'), f.invite(board, reader, 'viewer')]);
  assert.equal((await expectStatus(f.send(board, { actor: f.owner }), 200)).data.versionEmbeds, true);
  assert.equal((await expectStatus(f.send(board, { actor: reader }), 200)).data.versionEmbeds, undefined);
  assert.deepEqual((await expectStatus(f.send(managed, { actor: f.owner }), 200)).data, { embed: null });
  const notePath = `${board}/presenter-notes/${last.id}`;
  const privateNote = 'AsterMauve, aide-mémoire privé.';
  const { note } = (await expectStatus(f.send(notePath, { actor: f.owner }), 200)).data;
  await expectStatus(f.write(notePath, f.owner, { text: privateNote, expectedVersion: note.version, frameRevision: note.frameRevision }, 'PUT'), 200);
  const title = 'Version figée de la revue';
  const version = await f.save(board, f.owner, title);
  const access = attempt(version.id, { parentOrigin: `${parentOrigin}/`, days: 7 });
  const location = publicApi(access.id);
  const embedPath = publicPage(access.id);
  f.inspect(db => {
    const row = db.prepare('SELECT snapshot FROM board_versions WHERE id = ?').get(version.id);
    const objects = JSON.parse(row.snapshot);
    objects.find(object => object.id === card.id).cardAssigneeId = reader.id;
    objects.find(object => object.id === video.id).attachmentId = randomUUID();
    objects.find(object => object.id === externalImage.id).url = linkUrl;
    const snapshot = JSON.stringify(objects);
    db.prepare('UPDATE board_versions SET snapshot = ?, byte_count = ? WHERE id = ?').run(snapshot, Buffer.byteLength(snapshot), version.id);
  });
  await expectStatus(f.send(managed), 401, 'unauthorized');
  await expectStatus(f.send(managed, { actor: f.owner, pin: null }), 403, 'version_embed_account_changed');
  await expectStatus(f.send(managed, { actor: f.owner, pin: reader.id }), 403, 'version_embed_account_changed');
  await expectStatus(f.send(managed, { actor: f.owner, headers: { 'X-Canevif-Account': [f.owner.id, f.owner.id] } }), 403,
    'version_embed_account_changed');
  for (const member of [editor, reader]) {
    await expectStatus(f.send(managed, { actor: member }), 403);
    await expectStatus(f.write(managed, member, access.body), 403);
  }
  await expectStatus(f.send(managed, { actor: outsider }), 404, 'board_not_found');
  await expectStatus(f.send(managed, { actor: f.owner, method: 'POST', body: access.body, requestOrigin: null }), 403, 'invalid_origin');
  await expectStatus(f.send(managed, { actor: f.owner, method: 'POST', body: access.body, requestOrigin: parentOrigin }), 403, 'invalid_origin');
  for (const invalid of [{ parentOrigin: 'http://example.test' }, { parentOrigin: origin }, { days: 2 }]) {
    await expectStatus(f.write(managed, f.owner, { ...access.body, ...invalid }), 400, 'invalid_request');
  }
  const unrelated = await f.importBoard([frame('Autre tableau', 0)]);
  await expectStatus(f.write(managePath(unrelated), f.owner, access.body), 404, 'version_embed_unavailable');
  await expectStatus(f.send(location, { token: access.token }), 404, 'version_embed_unavailable');

  const outcomes = await Promise.all([f.write(managed, f.owner, access.body), f.write(managed, f.owner, access.body)]);
  assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 201]);
  const created = outcomes.find(result => result.status === 201);
  const confirmed = outcomes.find(result => result.status === 200);
  const embed = { id: access.id, versionId: version.id, name: title, parentOrigin, days: 7,
    createdAt: new Date(f.clock()).toISOString(), expiresAt: new Date(f.clock() + 7 * day).toISOString() };
  assert.deepEqual(created.data, { embed, created: true });
  assert.deepEqual(confirmed.data, { embed, created: false });
  assert.equal(created.raw.includes(access.token) || created.raw.includes(access.body.digest), false);
  assert.deepEqual((await expectStatus(f.send(managed, { actor: f.owner }), 200)).data, { embed });
  await expectStatus(f.write(managed, f.owner, { ...access.body, days: 1 }), 409, 'version_embed_request_changed');
  await expectStatus(f.write(managed, f.owner, attempt(version.id).body), 409, 'version_embed_exists');

  // Le même refus, mot pour mot, avec ou sans compte : une page donne toujours sa langue.
  const headers = { 'X-Canevif-Language': 'fr' };
  const closed = await expectStatus(f.send(location, { actor: f.owner, headers }), 404, 'version_embed_unavailable');
  assert.equal(closed.headers['set-cookie'], undefined);
  const wrong = await expectStatus(f.send(location, { token: attempt(version.id).token, headers }), 404, 'version_embed_unavailable');
  assert.equal(wrong.raw, closed.raw);
  await expectStatus(f.send(location, { token: access.token, requestOrigin: parentOrigin }), 403, 'invalid_origin');
  await expectStatus(f.send(board, { token: access.token }), 401, 'unauthorized');
  const full = await expectStatus(f.send(location, { token: access.token }), 200);
  assert.equal(full.headers['cross-origin-resource-policy'], 'same-origin');
  assert.equal(full.headers['set-cookie'], undefined);
  const snapshotBytes = Buffer.byteLength(full.raw);
  assert.ok(snapshotBytes > 0 && snapshotBytes <= 16 * 1024 * 1024);
  if (full.headers['content-length'] !== undefined) {
    assert.equal(Number(full.headers['content-length']), snapshotBytes);
  }
  assert.deepEqual(Object.keys(full.data).sort(), ['background', 'expiresAt', 'frameIds', 'objects', 'title']);
  const { objects, frameIds, background, expiresAt } = full.data;
  assert.equal(full.data.title, title);
  assert.deepEqual(frameIds, [last.id, first.id]);
  assert.equal(background, 'night');
  assert.equal(expiresAt, embed.expiresAt);
  assert.equal(objects.find(object => object.id === card.id).text, card.text);
  assert.equal(objects.find(object => object.id === image.id).url, pixel);
  assert.equal(objects.find(object => object.id === externalImage.id).url, undefined);
  assert.equal(objects.find(object => object.id === video.id).attachmentId, null);
  assert.equal([access.token, access.body.digest, privateNote, linkUrl, reader.id, 'cardAssigneeId'].some(value => full.raw.includes(value)), false);
  const ping = await expectStatus(f.send(location, { method: 'HEAD', token: access.token }), 200);
  assert.equal(ping.raw, '');
  assert.equal(ping.headers['set-cookie'], undefined);
  await expectStatus(f.send(location, { method: 'HEAD' }), 404);

  const page = await expectStatus(f.send(embedPath, { headers: { 'Sec-Fetch-Site': 'cross-site' } }), 200);
  assert.match(page.raw, /Canevif intégré/u);
  assert.equal(page.headers['x-frame-options'], undefined);
  assert.equal(page.headers['set-cookie'], undefined);
  assert.equal(page.headers['referrer-policy'], 'no-referrer');
  const policy = page.headers['content-security-policy'].split(';').map(item => item.trim());
  assert.deepEqual(policy.filter(item => item.startsWith('frame-ancestors')), [`frame-ancestors ${parentOrigin}`]);
  assert.ok(policy.includes(`connect-src ${origin}${location}`) && policy.includes('img-src data:') && policy.includes("frame-src 'none'"));
  assert.equal((await expectStatus(f.send(embedPath, { method: 'HEAD' }), 200)).raw, '');
  const ordinary = await f.send('/');
  assert.equal(ordinary.status, 200);
  assert.equal(ordinary.headers['x-frame-options'], 'DENY');
  assert.match(ordinary.headers['content-security-policy'], /frame-ancestors 'none'/u);
  for (const path of ['/embed', '/embed.html', `${embedPath}/`, `${embedPath}?mode=preview`, publicPage(randomUUID())]) {
    const denied = await expectStatus(f.send(path), 404);
    assert.equal(denied.headers['x-frame-options'], 'DENY');
    assert.ok(!denied.headers['content-security-policy']?.includes(parentOrigin));
  }
  assert.equal((await expectStatus(f.send(embedPath, { requestHost: 'autre-recette.example.test' }), 404)).headers['x-frame-options'], 'DENY');
  await expectStatus(f.send(`${location}?metadata=1`, { token: access.token }), 404);
  assert.equal(await f.editObject(board, card.id, 'Carte du tableau modifiée'), 1);
  assert.equal((await expectStatus(f.send(location, { token: access.token }), 200)).raw, full.raw);
  await f.restart();
  assert.equal((await expectStatus(f.send(location, { token: access.token }), 200)).raw, full.raw);

  await expectStatus(f.write(managed, editor, { id: access.id }, 'DELETE'), 403);
  const removed = await expectStatus(f.write(managed, f.owner, { id: access.id }, 'DELETE'), 200);
  assert.deepEqual(removed.data, { embed: null, removed: true });
  assert.deepEqual((await expectStatus(f.write(managed, f.owner, { id: access.id }, 'DELETE'), 200)).data, { embed: null, removed: false });
  assert.deepEqual({ ...f.tombstone(access.id) }, { wiped: 1, reason: 'revoked', retired_at: f.clock() });
  await expectStatus(f.write(managed, f.owner, access.body), 404, 'version_embed_unavailable');
  await expectStatus(f.send(location, { token: access.token }), 404, 'version_embed_unavailable');
  assert.equal((await expectStatus(f.send(embedPath), 404)).headers['x-frame-options'], 'DENY');
});

test('an expired, archived or transferred publication cannot revive its token or identifier', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const successor = await f.register('Nouvelle propriétaire');
  const board = await f.importBoard([frame('Page de recette', 0)]);
  const managed = managePath(board);
  await f.invite(board, successor, 'editor');
  const version = await f.save(board);
  const publish = (access, actor = f.owner) => f.write(managed, actor, access.body);
  const read = access => f.send(publicApi(access.id), { token: access.token });
  const expiring = attempt(version.id);
  await expectStatus(publish(expiring), 201);
  f.advance(day - 1);
  await expectStatus(read(expiring), 200);
  f.advance(1);
  await expectStatus(read(expiring), 404, 'version_embed_unavailable');
  assert.deepEqual((await expectStatus(f.send(managed, { actor: f.owner }), 200)).data, { embed: null });
  const archived = attempt(version.id);
  await expectStatus(publish(archived), 201);
  assert.deepEqual({ ...f.tombstone(expiring.id) }, { wiped: 1, reason: 'expired', retired_at: f.clock() });
  await expectStatus(publish(expiring), 404, 'version_embed_unavailable');
  await expectStatus(f.write(`${board}/archive`, f.owner), 200);
  await expectStatus(read(archived), 404, 'version_embed_unavailable');
  assert.equal((await expectStatus(f.send(publicPage(archived.id)), 404)).headers['x-frame-options'], 'DENY');
  assert.equal(f.tombstone(archived.id).wiped, 1);
  await expectStatus(f.write(`${board}/restore`, f.owner, {}), 200);
  await f.invite(board, successor, 'editor');
  await expectStatus(publish(archived), 404, 'version_embed_unavailable');
  const transferred = attempt(version.id);
  await expectStatus(publish(transferred), 201);
  await expectStatus(f.write(`${board}/ownership`, f.owner, { userId: successor.id }), 200);
  await expectStatus(read(transferred), 404, 'version_embed_unavailable');
  assert.equal(f.tombstone(transferred.id).wiped, 1);
  await expectStatus(f.send(managed, { actor: f.owner }), 403);
  assert.deepEqual((await expectStatus(f.send(managed, { actor: successor }), 200)).data, { embed: null });
  await expectStatus(publish(transferred, successor), 404, 'version_embed_unavailable');
  const current = attempt(version.id);
  await expectStatus(publish(current, successor), 201);
  await expectStatus(read(current), 200);
  await f.restart(false);
  await expectStatus(read(current), 404, 'not_found');
  assert.equal((await expectStatus(f.send(publicPage(current.id)), 404)).headers['x-frame-options'], 'DENY');
  await f.restart(true);
  await expectStatus(read(current), 200);
  await expectStatus(read(transferred), 404, 'version_embed_unavailable');

  const { organization } = (await expectStatus(f.write('/api/organizations', successor, { name: 'Organisation de recette' }), 201)).data;
  const { space } = (await expectStatus(f.write(`/api/organizations/${organization.id}/spaces`, successor, { name: 'Espace de recette' }), 201)).data;
  const { board: organizationBoard } = (await expectStatus(f.write('/api/boards', successor, { name: 'Version interne', spaceId: space.id }), 201)).data;
  const organizationPath = `/api/boards/${organizationBoard.id}`;
  const privateVersion = await f.save(organizationPath, successor);
  assert.equal((await expectStatus(f.send(organizationPath, { actor: successor }), 200)).data.versionEmbeds, undefined);
  await expectStatus(f.write(managePath(organizationPath), successor, attempt(privateVersion.id).body), 404, 'version_embed_unavailable');
});

test('renaming a version updates its publication, and deleting it closes public access for good', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const board = await f.importBoard([frame('Page de recette', 0)]);
  const version = await f.save(board);
  const path = `${board}/versions/${version.id}`;
  const access = attempt(version.id);
  await expectStatus(f.write(managePath(board), f.owner, access.body), 201);
  const read = () => f.send(publicApi(access.id), { token: access.token });
  assert.equal((await expectStatus(read(), 200)).data.title, version.name);
  await expectStatus(f.write(path, f.owner, { name: 'Version publiée', expectedName: version.name }, 'PATCH'), 200);
  assert.equal((await expectStatus(read(), 200)).data.title, 'Version publiée');
  await expectStatus(f.send(path, { method: 'DELETE', actor: f.owner }), 200);
  await expectStatus(read(), 404, 'version_embed_unavailable');
  await expectStatus(f.send(publicPage(access.id)), 404);
  assert.deepEqual((await expectStatus(f.send(managePath(board), { actor: f.owner }), 200)).data, { embed: null });
});

test('a focused publication commits both rows and rejects widening or changing its replay', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const outer = frame('Sommaire privé', 0);
  const focused = { ...frame('Zone de livraison', 24), frameParentId: outer.id };
  const other = frame('Autre chapitre', 480);
  const released = { id: randomUUID(), type: 'sticky', x: 60, y: 73, w: 160, h: 90,
    frameParentId: focused.id, text: 'Contenu publié' };
  const overlapped = { ...released, id: randomUUID(), frameParentId: outer.id, text: 'Note privée superposée' };
  const crossing = { id: randomUUID(), type: 'connector', x: 60, y: 73, w: 180, h: 20, text: 'Lien extérieur',
    frameParentId: focused.id, fromId: released.id, toId: overlapped.id };
  const board = await f.importBoard([outer, focused, other, released, overlapped, crossing], { background: 'night' });
  const version = await f.save(board, f.owner, 'Nom interne de la version');
  const foreign = frame('Zone d’une autre version', 0);
  const foreignBoard = await f.importBoard([foreign]);
  await f.save(foreignBoard);
  const managed = managePath(board);

  for (const invalidRoot of [foreign.id, released.id]) {
    const bad = attempt(version.id, { frameId: invalidRoot });
    await expectStatus(f.write(managed, f.owner, bad.body), 400, 'invalid_request');
    await expectStatus(f.send(publicApi(bad.id), { token: bad.token }), 404, 'version_embed_unavailable');
  }

  const access = attempt(version.id, { frameId: focused.id });
  const location = publicApi(access.id);
  const count = table => f.inspect(db => db.prepare('SELECT COUNT(*) AS size FROM ' + table).get().size);
  f.inspect(db => db.exec("CREATE TRIGGER test_abort_embed_scope BEFORE INSERT ON board_version_embed_scopes"
    + " BEGIN SELECT RAISE(ABORT, 'Synthetic embed scope failure'); END;"));
  try {
    await expectStatus(f.write(managed, f.owner, access.body), 500, 'internal_error');
    assert.equal(count('board_version_embeds'), 0);
    assert.equal(count('board_version_embed_scopes'), 0);
    assert.equal(count('board_version_embed_audit'), 0);
    assert.deepEqual((await expectStatus(f.send(managed, { actor: f.owner }), 200)).data, { embed: null });
    await expectStatus(f.send(location, { token: access.token }), 404, 'version_embed_unavailable');
    await expectStatus(f.send(location, { method: 'HEAD', token: access.token }), 404);
  } finally {
    f.inspect(db => db.exec('DROP TRIGGER test_abort_embed_scope'));
  }

  const created = (await expectStatus(f.write(managed, f.owner, access.body), 201)).data;
  assert.equal(created.created, true);
  assert.equal(created.embed.frameId, focused.id);
  assert.equal(count('board_version_embeds'), 1);
  assert.equal(count('board_version_embed_scopes'), 1);
  assert.equal(count('board_version_embed_audit'), 1);
  assert.deepEqual((await expectStatus(f.write(managed, f.owner, access.body), 200)).data, { embed: created.embed, created: false });
  await expectStatus(f.write(managed, f.owner, { ...access.body, frameId: other.id }), 409, 'version_embed_request_changed');
  const { frameId, ...wholeBoard } = access.body;
  await expectStatus(f.write(managed, f.owner, wholeBoard), 409, 'version_embed_request_changed');

  const full = await expectStatus(f.send(location, { token: access.token }), 200);
  assert.equal(full.headers['set-cookie'], undefined);
  assert.deepEqual(Object.keys(full.data).sort(), ['expiresAt', 'frameId', 'frameIds', 'objects', 'title']);
  assert.equal(full.data.title, focused.text);
  assert.equal(full.data.frameId, focused.id);
  assert.deepEqual(full.data.frameIds, [focused.id]);
  assert.deepEqual(full.data.objects.map(object => object.id), [focused.id, released.id]);
  assert.equal(full.data.objects[0].frameParentId, undefined);
  assert.equal(full.data.objects[1].frameParentId, focused.id);
  assert.equal(full.data.objects[1].text, released.text);
  assert.equal([outer.id, overlapped.id, other.id, crossing.id, overlapped.text, crossing.text,
    version.name, access.body.digest, access.token].some(value => full.raw.includes(value)), false);
  assert.equal((await expectStatus(f.send(location, { method: 'HEAD', token: access.token }), 200)).raw, '');
});

test('a publication gives the colours of the labels it shows and never names another', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const zone = { id: randomUUID(), type: 'frame', text: 'Publique', x: 0, y: 0, w: 400, h: 300 };
  const sticky = (text, tags, rest) => ({ id: randomUUID(), type: 'sticky', text, x: 20, y: 40, w: 150, h: 150, tags, ...rest });
  const [shown, listed, internal, unused] = [{ label: 'Validé', color: '#2f9e5b' }, { label: 'Sans teinte' },
    { label: 'Interne', color: '#d9413b' }, { label: 'Abandonné', color: '#2f66e8' }];
  const board = await f.importBoard([zone, sticky('Dedans', ['Validé', 'Sans teinte'], { frameParentId: zone.id }), sticky('Dehors', ['Interne'], { x: 600 })],
    { stickyTags: [shown, listed, internal, unused] });
  const version = await f.save(board);
  const publish = async options => {
    const access = attempt(version.id, options);
    await expectStatus(f.write(managePath(board), f.owner, access.body), 201);
    const { data } = await expectStatus(f.send(publicApi(access.id), { token: access.token }), 200);
    await expectStatus(f.write(managePath(board), f.owner, { id: access.id }, 'DELETE'), 200);
    return data;
  };
  const focused = await publish({ frameId: zone.id });
  assert.deepEqual(focused.tagColors, [shown]);
  assert.doesNotMatch(JSON.stringify(focused), /Interne|Abandonné/u);
  const whole = await publish();
  assert.deepEqual(whole.tagColors, [shown, internal]);
  assert.doesNotMatch(JSON.stringify(whole), /Abandonné/u);
});

test('focused public reads fail closed when the stored scope changes and survive a valid restart until retired', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const focused = frame('Zone publiée', 0);
  const other = frame('Zone à garder privé', 460);
  const board = await f.importBoard([focused, other]);
  const version = await f.save(board);
  const managed = managePath(board);
  const access = attempt(version.id, { frameId: focused.id });
  const read = (publication, method = 'GET') => f.send(publicApi(publication.id), { token: publication.token, method });
  const denied = async publication => {
    await expectStatus(read(publication), 404, 'version_embed_unavailable');
    assert.equal((await expectStatus(read(publication, 'HEAD'), 404)).raw, '');
  };

  await expectStatus(f.write(managed, f.owner, access.body), 201);
  const { raw } = await expectStatus(read(access), 200);
  await expectStatus(read(access, 'HEAD'), 200);
  f.inspect(db => db.prepare('UPDATE board_version_embed_scopes SET frame_id = ? WHERE embed_id = ?').run(other.id, access.id));
  await denied(access);
  f.inspect(db => db.prepare('DELETE FROM board_version_embed_scopes WHERE embed_id = ?').run(access.id));
  await denied(access);
  f.inspect(db => db.prepare('INSERT INTO board_version_embed_scopes (embed_id, frame_id) VALUES (?, ?)').run(access.id, focused.id));

  await f.restart();
  assert.equal((await expectStatus(read(access), 200)).raw, raw);
  assert.equal((await expectStatus(read(access, 'HEAD'), 200)).raw, '');
  f.advance(day - 1);
  assert.equal((await expectStatus(read(access), 200)).raw, raw);
  f.advance(1);
  await denied(access);
  assert.deepEqual((await expectStatus(f.send(managed, { actor: f.owner }), 200)).data, { embed: null });

  const replacement = attempt(version.id, { frameId: focused.id });
  await expectStatus(f.write(managed, f.owner, replacement.body), 201);
  assert.deepEqual({ ...f.tombstone(access.id) }, { wiped: 1, reason: 'expired', retired_at: f.clock() });
  await expectStatus(read(replacement), 200);
  const removed = await expectStatus(f.write(managed, f.owner, { id: replacement.id }, 'DELETE'), 200);
  assert.deepEqual(removed.data, { embed: null, removed: true });
  await denied(replacement);
  await expectStatus(f.write(managed, f.owner, replacement.body), 404, 'version_embed_unavailable');
});

const liveApi = id => '/api/embeds/live/' + id;
const manageLive = board => board + '/live-embed';
const liveAttempt = () => {
  const token = randomBytes(32).toString('base64url');
  const digest = createHash('sha256').update(`${sealedName}-live-board-embed\0`).update(token).digest('hex');
  return { token, body: { id: randomUUID(), parentOrigin, days: 1, digest } };
};

test('live board embeds have a separate opt-in and HTTPS admission', { timeout: 12_000 }, async t => {
  for (const [settings, secureCookies] of [
    [{ CANEVIF_LIVE_BOARD_EMBEDS: '1' }, true],
    [{ CANEVIF_LIVE_BOARD_EMBEDS: '1', CANEVIF_PUBLIC_ORIGIN: origin }, false],
  ]) {
    assert.throws(() => withEmbedEnvironment(settings, () => createCanevifServer({ dbPath: ':memory:', secureCookies })),
      /CANEVIF_LIVE_BOARD_EMBEDS needs CANEVIF_PUBLIC_ORIGIN/u);
  }
  const f = await fixture(t);
  const board = await f.importBoard([]);
  const publication = liveAttempt();
  const id = publication.body.id;
  assert.equal((await expectStatus(f.send(board, { actor: f.owner }), 200)).data.liveBoardEmbeds, undefined);
  await expectStatus(f.write(manageLive(board), f.owner, publication.body), 404, 'not_found');
  await expectStatus(f.send(liveApi(id), { token: publication.token }), 404, 'not_found');
  assert.equal((await expectStatus(f.send('/embed/live/' + id), 404)).headers['x-frame-options'], 'DENY');

  await f.restart(false, true);
  assert.equal((await expectStatus(f.send(board, { actor: f.owner }), 200)).data.liveBoardEmbeds, true);
  await expectStatus(f.write(managePath(board), f.owner, {}), 404, 'not_found');
  const self = { ...publication.body, parentOrigin: origin };
  await expectStatus(f.write(manageLive(board), f.owner, self), 400);
  await expectStatus(f.write(manageLive(board), f.owner, publication.body), 201);
  await f.restart(false, true);
  assert.equal((await f.send(liveApi(id), { token: publication.token })).status, 200);
});

test('live viewers revalidate ETags, receive bounded current objects and keep the frozen publication separate', { timeout: 18_000 }, async t => {
  const f = await fixture(t, true, true);
  const editor = await f.register('Éditeur de recette');
  const root = frame('Avant édition', 0);
  const note = { id: randomUUID(), type: 'sticky', text: 'Contenu publié', x: 70, y: 80, w: 200, h: 90,
    frameParentId: root.id, linkUrl: 'https://exemple.test/liens-confidentiels' };
  const image = { id: randomUUID(), type: 'image', url: pixel, imageAlt: 'Image privée de recette', x: 260, y: 80, w: 80, h: 50 };
  const board = await f.importBoard([root, note, image], { background: 'mint' });
  await f.invite(board, editor, 'editor');
  await expectStatus(f.write(board + '/comments', f.owner, { text: 'Commentaire privé de recette' }), 201);
  const version = await f.save(board);
  const frozen = attempt(version.id);
  await expectStatus(f.write(managePath(board), f.owner, frozen.body), 201);

  const legacyImage = { ...image, url: 'https://ressource-privee.example.test/illustration.png' };
  f.inspect(db => db.prepare('UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?')
    .run(JSON.stringify(legacyImage), board.split('/').at(-1), image.id));

  const publication = liveAttempt();
  const id = publication.body.id;
  await expectStatus(f.write(manageLive(board), editor, publication.body), 403, 'forbidden');
  await expectStatus(f.send(manageLive(board), { method: 'POST', actor: f.owner, pin: editor.id, body: publication.body }),
    403, 'live_board_embed_account_changed');
  await expectStatus(f.send(manageLive(board), { method: 'POST', actor: f.owner, requestOrigin: null, body: publication.body }), 403);

  const { data: { embed } } = await expectStatus(f.write(manageLive(board), f.owner, publication.body), 201);
  assert.equal(embed.id, id);
  assert.deepEqual(Object.keys(embed).sort(), ['createdAt', 'days', 'expiresAt', 'id', 'name', 'parentOrigin']);
  await expectStatus(f.write(manageLive(board), f.owner, publication.body), 200);
  await expectStatus(f.write(manageLive(board), f.owner, { ...publication.body, days: 7 }), 409, 'live_board_embed_request_changed');

  const shell = await expectStatus(f.send('/embed/live/' + id), 200);
  assert.ok(shell.headers['content-security-policy'].includes('frame-ancestors ' + parentOrigin));
  assert.ok(shell.headers['content-security-policy'].includes('connect-src ' + origin + liveApi(id)));
  assert.equal(shell.headers['referrer-policy'], 'no-referrer');
  assert.equal(shell.headers['x-frame-options'], undefined);
  assert.equal(shell.headers['set-cookie'], undefined);
  assert.equal(shell.raw.includes(publication.token), false);

  const read = options => f.send(liveApi(id), { token: publication.token, ...options });
  const first = await read();
  assert.equal(first.status, 200);
  assert.equal(first.headers['cache-control'], 'private, no-store');
  assert.equal(first.headers['set-cookie'], undefined);
  assert.equal(first.headers['cross-origin-resource-policy'], 'same-origin');
  assert.equal(first.headers['x-canevif-view-lease-ms'], '8000');
  assert.match(first.headers.etag, /^"[0-9a-f]{64}"$/u);
  const validator = { 'If-None-Match': first.headers.etag };
  assert.deepEqual(first.data.objects, [root, { ...note, linkUrl: undefined }].map(object => Object.fromEntries(
    Object.entries(object).filter(([, value]) => value !== undefined))));
  assert.deepEqual(first.data.frameIds, [root.id]);
  assert.equal(first.data.background, 'mint');
  for (const value of ['Commentaire privé', 'Image privée', 'exemple.test', legacyImage.url, publication.token, f.owner.email]) assert.ok(!first.raw.includes(value));

  const unchanged = await read({ headers: validator });
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.raw, '');
  assert.equal(unchanged.headers['cache-control'], 'private, no-store');
  assert.equal(unchanged.headers['x-canevif-view-lease-ms'], '8000');
  assert.equal((await read({ method: 'HEAD' })).raw, '');
  await expectStatus(f.send(liveApi(id), { actor: f.owner, headers: validator }), 404, 'live_board_embed_unavailable');
  await expectStatus(read({ token: frozen.token, headers: validator }), 404, 'live_board_embed_unavailable');
  await expectStatus(f.send(publicApi(frozen.id), { token: publication.token }), 404, 'version_embed_unavailable');

  await f.editObject(board, root.id, 'Après édition');
  const updated = await read({ headers: validator });
  assert.equal(updated.status, 200);
  assert.notEqual(updated.headers.etag, first.headers.etag);
  assert.equal(updated.data.objects[0].text, 'Après édition');
  const staticRead = await expectStatus(f.send(publicApi(frozen.id), { token: frozen.token }), 200);
  assert.equal(staticRead.data.objects[0].text, root.text);

  await expectStatus(f.write(manageLive(board), f.owner, { id }, 'DELETE'), 200);
  await expectStatus(read({ headers: { 'If-None-Match': updated.headers.etag } }), 404, 'live_board_embed_unavailable');
  await expectStatus(f.send('/embed/live/' + id), 404, 'live_board_embed_unavailable');
  await expectStatus(f.write(manageLive(board), f.owner, publication.body), 404, 'live_board_embed_unavailable');
  await expectStatus(f.send(publicApi(frozen.id), { token: frozen.token }), 200);
});

test('a live publication never sends the content of a hidden step of the plan', { timeout: 12_000 }, async t => {
  const f = await fixture(t, true, true);
  const [open, secret] = [frame('Contexte', 0), frame('Budget réservé', 900)];
  const note = { id: randomUUID(), type: 'sticky', text: 'Montant réservé', x: 960, y: 80, w: 120, h: 90, frameParentId: secret.id };
  // Une carte ne se publie jamais ; la liaison qui y mène se cache pourtant avec la zone.
  const card = { id: randomUUID(), type: 'card', text: 'Fournisseur réservé', x: 1100, y: 80, w: 120, h: 90, frameParentId: secret.id };
  const link = { id: randomUUID(), type: 'connector', x: 100, y: 100, w: 1060, h: 25, fromId: open.id, toId: card.id, text: 'Tarif réservé' };
  const board = await f.importBoard([open, secret, note, card, link]);
  const publication = liveAttempt();
  await expectStatus(f.write(manageLive(board), f.owner, publication.body), 201);
  const read = async options => {
    const response = await f.send(liveApi(publication.body.id), { token: publication.token, ...options });
    assert.equal(response.status, 200);
    return response;
  };
  const first = await read();
  assert.deepEqual(first.data.frameIds, [open.id, secret.id]);
  assert.equal(first.raw.includes('Tarif réservé'), true);

  const { data: scene } = await expectStatus(f.send(board, { actor: f.owner }), 200);
  const outline = board + '/presentation-outline';
  const { data: { outline: { version } } } = await expectStatus(f.send(outline, { actor: f.owner, headers: { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1' } }), 200);
  const plan = await expectStatus(f.send(outline, { method: 'PATCH', actor: f.owner, headers: { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1' },
    body: { action: 'add', kind: 'frame', objectId: secret.id, observedRevision: scene.revision, expectedVersion: version, draftScope: scene.draftScope } }), 200);
  const { id: objectId, generation } = plan.data.outline.steps[0];
  const cover = async action => (await expectStatus(f.write(outline + '/covers', f.owner, { action, objectId, generation, draftScope: scene.draftScope }, 'PATCH'), 200)).data;
  // Une vue en direct suit le rideau : elle ne compte pas parmi ce qui montre encore l’étape.
  assert.equal((await cover('hide')).readableElsewhere, undefined);

  const hidden = await read({ headers: { 'If-None-Match': first.headers.etag } });
  assert.equal(hidden.raw.includes('réservé'), false);
  assert.deepEqual(hidden.data.objects.map(({ id, text }) => [id, text]), [[open.id, 'Contexte'], ['_step-1', 'Étape masquée']]);
  assert.deepEqual(hidden.data.frameIds, [open.id, '_step-1']);
  await cover('reveal');
  assert.equal((await read()).headers.etag, first.headers.etag);

  // Une version publiée garde ce qu’elle montrait, jusqu’à son retrait.
  const frozen = attempt((await f.save(board)).id);
  await expectStatus(f.write(managePath(board), f.owner, frozen.body), 201);
  assert.equal((await cover('hide')).readableElsewhere, true);
  assert.equal((await cover('reveal')).readableElsewhere, undefined);
  await expectStatus(f.write(managePath(board), f.owner, { id: frozen.id }, 'DELETE'), 200);
  assert.equal((await cover('hide')).readableElsewhere, undefined);
});

test('a live publication shows a new grid with its title, but never a hidden title, whatever its size', { timeout: 12_000 }, async t => {
  const f = await fixture(t, false, true);
  const board = await f.importBoard([frame('Contexte', 0)]);
  const { data: { revision, draftScope } } = await expectStatus(f.send(board, { actor: f.owner }), 200);
  const id = randomUUID();
  await expectStatus(f.write(board + '/grid-areas', f.owner, { id: randomUUID(), draftScope, observedRevision: revision,
    areas: [{ id, expected: null, next: { x: 900, y: 100, w: 420, text: 'Budget réservé', noteIds: [] } }], notes: [] }), 200);
  const publication = liveAttempt();
  await expectStatus(f.write(manageLive(board), f.owner, publication.body), 201);
  const read = async () => {
    const { status, data, raw } = await f.send(liveApi(publication.body.id), { token: publication.token });
    assert.equal(status, 200);
    return { raw, grid: data.objects.find(object => object.id === id) };
  };
  const { text, y, h } = (await read()).grid;
  assert.deepEqual([text, y, h], ['Budget réservé', 36, 144]);
  await f.editObject(board, id, { fontSize: 1e6 });
  assert.equal((await read()).grid.h, 1e6);
  const observedRevision = await f.editObject(board, id, { fontSize: 36 });
  await f.editObject(board, id, { frameTitleHidden: true }, { x: 900, y: 100, parentId: null, frameAppearance: { observedRevision, style: { frameTitleHidden: false } } });
  const { raw, grid } = await read();
  assert.deepEqual([raw.includes('réservé'), grid.y, grid.h], [false, 100, 80]);
});

test('a hidden step too heavy to be published still keeps back what it carries', { timeout: 12_000 }, async t => {
  const f = await fixture(t, false, true);
  const url = 'data:image/png;base64,' + 'A'.repeat(200_000);
  const open = frame('Contexte', 0);
  const [area, picture] = [{ ...frame('Budget réservé', 900), url }, { ...frame('Plan réservé', 1_800), type: 'image', url }];
  const note = { id: randomUUID(), type: 'sticky', text: 'Montant réservé', x: 860, y: 80, w: 120, h: 90, frameParentId: area.id };
  const caption = { id: randomUUID(), type: 'text', text: 'Légende réservée', x: 1_820, y: 200, w: 200, h: 40 };
  const links = [area, picture].map((target, index) => ({ id: randomUUID(), type: 'connector', x: 100, y: 100 + index, w: 900, h: 25, fromId: open.id, toId: target.id, text: 'Tarif réservé' }));
  const board = await f.importBoard([open, area, picture, note, caption, ...links]);
  const publication = liveAttempt();
  await expectStatus(f.write(manageLive(board), f.owner, publication.body), 201);
  const read = async () => {
    const { status, data } = await f.send(liveApi(publication.body.id), { token: publication.token });
    assert.equal(status, 200);
    return data.objects.map(({ id }) => id);
  };
  const outline = board + '/presentation-outline';
  const headers = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Objects': '1' };
  const { data: { revision, draftScope } } = await expectStatus(f.send(board, { actor: f.owner }), 200);
  assert.deepEqual((await read()).toSorted(), [open, note, caption, ...links].map(({ id }) => id).toSorted());
  for (const { id: objectId, type: kind } of [area, picture]) {
    const { data: { outline: { version: expectedVersion } } } = await expectStatus(f.send(outline, { actor: f.owner, headers }), 200);
    const { data: { outline: { steps } } } = await expectStatus(f.send(outline, { method: 'PATCH', actor: f.owner, headers,
      body: { action: 'add', kind, objectId, observedRevision: revision, expectedVersion, draftScope } }), 200);
    const { generation } = steps.find(step => step.id === objectId);
    await expectStatus(f.write(outline + '/covers', f.owner, { action: 'hide', objectId, generation, draftScope }, 'PATCH'), 200);
  }
  assert.deepEqual(await read(), [open.id]);
});

test('live publications retire on expiry, archive or ownership change and cannot expose organizations', { timeout: 18_000 }, async t => {
  const f = await fixture(t, false, true);
  const successor = await f.register('Nouveau propriétaire de recette');
  const board = await f.importBoard([frame('Tableau', 0)]);
  await f.invite(board, successor, 'editor');
  const publish = (record, actor = f.owner) => expectStatus(f.write(manageLive(board), actor, record.body), 201);
  const read = (record, headers) => f.send(liveApi(record.body.id), { token: record.token, headers });
  const expired = liveAttempt();
  await publish(expired);
  const { headers: { etag } } = await read(expired);
  f.advance(day - 1);
  assert.equal((await read(expired, { 'If-None-Match': etag })).headers['x-canevif-view-lease-ms'], '1');
  f.advance(1);
  await expectStatus(read(expired, { 'If-None-Match': etag }), 404, 'live_board_embed_unavailable');

  const archived = liveAttempt();
  await publish(archived);
  await expectStatus(f.write(board + '/archive', f.owner), 200);
  await expectStatus(f.write(board + '/restore', f.owner, {}), 200);
  await expectStatus(read(archived), 404, 'live_board_embed_unavailable');
  await f.invite(board, successor, 'editor');

  const transfer = liveAttempt();
  await publish(transfer);
  await expectStatus(f.write(board + '/ownership', f.owner, { userId: successor.id }), 200);
  await expectStatus(read(transfer), 404, 'live_board_embed_unavailable');
  const current = liveAttempt();
  await publish(current, successor);

  const { data: { organization } } = await expectStatus(f.write('/api/organizations', successor, { name: 'Organisation privée' }), 201);
  const { data: { space } } = await expectStatus(f.write('/api/organizations/' + organization.id + '/spaces', successor, { name: 'Espace privé' }), 201);
  const { data } = await expectStatus(f.write('/api/boards', successor, { name: 'Tableau privé', spaceId: space.id }), 201);
  const privateBoard = '/api/boards/' + data.board.id;
  await expectStatus(f.write(manageLive(privateBoard), successor, liveAttempt().body), 404, 'live_board_embed_unavailable');
  const boardId = board.split('/').at(-1);
  f.inspect(db => db.prepare('INSERT INTO organization_boards(board_id, organization_id, space_id) VALUES (?, ?, ?)').run(boardId, organization.id, space.id));
  await expectStatus(read(current), 404, 'live_board_embed_unavailable');
  f.inspect(db => db.prepare('DELETE FROM organization_boards WHERE board_id = ?').run(boardId));
  await expectStatus(read(current), 404, 'live_board_embed_unavailable');
});

test('live boards refuse unbounded projections before publishing and on subsequent reads', { timeout: 16_000 }, async t => {
  const f = await fixture(t, false, true);
  const board = await f.importBoard([]);
  const boardId = board.split('/').at(-1);
  const addRows = count => f.inspect(db => {
    db.exec('BEGIN IMMEDIATE');
    const insert = db.prepare('INSERT INTO board_objects(board_id, id, payload, created_revision) VALUES (?, ?, ?, 0)');
    for (let index = 0; index < count; index++) {
      const row = { id: randomUUID(), type: 'sticky', x: 15, y: index, w: 80, h: 55, text: 'Objet borné' };
      insert.run(boardId, row.id, JSON.stringify(row));
    }
    // Comme toute écriture d’objet : la révision avance avec elle.
    db.prepare('UPDATE boards SET revision = revision + 1 WHERE id = ?').run(boardId);
    db.exec('COMMIT');
  });
  const first = liveAttempt();
  addRows(2_001);
  await expectStatus(f.write(manageLive(board), f.owner, first.body), 409, 'live_board_embed_projection_limit');
  assert.deepEqual((await expectStatus(f.send(manageLive(board), { actor: f.owner }), 200)).data, { embed: null });
  f.inspect(db => db.prepare('DELETE FROM board_objects WHERE board_id = ?').run(boardId));
  await expectStatus(f.write(manageLive(board), f.owner, first.body), 201);
  const read = () => f.send(liveApi(first.body.id), { token: first.token });
  assert.equal((await read()).status, 200);
  addRows(2_001);
  await expectStatus(read(), 404, 'live_board_embed_unavailable');
});

test('deux cent cinquante lecteurs d’une publication ne retiennent pas le serveur, et un droit retiré arrête chacun', { timeout: 90_000 }, async t => {
  const f = await fixture(t, true, true);
  const notes = Array.from({ length: 1900 }, (_, index) => ({ id: randomUUID(), type: 'sticky', text: `${index} `.padEnd(600, 'mot '), x: index % 50 * 220, y: Math.floor(index / 50) * 220, w: 200, h: 200 }));
  const board = await f.importBoard(notes);
  const frozen = attempt((await f.save(board)).id);
  await expectStatus(f.write(managePath(board), f.owner, frozen.body), 201);
  const live = liveAttempt();
  await expectStatus(f.write(manageLive(board), f.owner, live.body), 201);

  /** Un lecteur qui ne lit pas le contenu : l’essai mesure le serveur, dans le même fil. */
  const reader = (path, token) => new Promise((resolve, reject) => {
    const asked = request(`${f.url}${path}`, { headers: { Host: host, Authorization: `Bearer ${token}` }, agent: false }, incoming => {
      let bytes = 0;
      incoming.on('data', chunk => { bytes += chunk.length; });
      incoming.on('end', () => resolve({ status: incoming.statusCode, bytes }));
      incoming.on('error', reject);
    });
    asked.on('error', reject);
    asked.end();
  });
  const crowd = async (path, token) => {
    const delay = monitorEventLoopDelay({ resolution: 5 });
    delay.enable();
    const answers = await Promise.all(Array.from({ length: 250 }, () => reader(path, token)));
    delay.disable();
    assert.deepEqual(new Set(answers.map(({ status }) => status)), new Set([200]));
    assert.equal(new Set(answers.map(({ bytes }) => bytes)).size, 1);
    assert.ok(answers[0].bytes > 1_000_000, String(answers[0].bytes));
    return Math.round(delay.max / 1e6);
  };
  const stops = [await crowd(liveApi(live.body.id), live.token), await crowd(publicApi(frozen.id), frozen.token)];
  t.diagnostic(`plus longs arrêts : ${stops.join(' et ')} ms`);
  assert.ok(stops.every(stop => stop < 200), `${stops} ms`);

  // Ce que la mémoire garde ne vaut aucun droit : un mauvais jeton, puis un retrait.
  const other = randomBytes(32).toString('base64url');
  await expectStatus(f.send(liveApi(live.body.id), { token: other }), 404, 'live_board_embed_unavailable');
  await expectStatus(f.send(publicApi(frozen.id), { token: other }), 404, 'version_embed_unavailable');
  await expectStatus(f.write(manageLive(board), f.owner, { id: live.body.id }, 'DELETE'), 200);
  await expectStatus(f.write(managePath(board), f.owner, { id: frozen.id }, 'DELETE'), 200);
  await expectStatus(f.send(liveApi(live.body.id), { token: live.token }), 404, 'live_board_embed_unavailable');
  await expectStatus(f.send(publicApi(frozen.id), { token: frozen.token }), 404, 'version_embed_unavailable');
});
