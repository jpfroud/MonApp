import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { iconPaths } from '../../server/icons/library.mjs';
import { encodeIcon } from '../../server/icons/png.mjs';
import { observePictogramCommit } from '../../src/pictogram-history.ts';
import { firstIcon, libraryIcon } from '../support/icons.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

function png(red, size = 192) {
  function chunk(type, value) {
    const bytes = Buffer.alloc(value.length + 12);
    bytes.writeUInt32BE(value.length);
    bytes.write(type, 4);
    value.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size);
  header.writeUInt32BE(size, 4);
  header.set([8, 6], 8);
  const pixels = Buffer.alloc(size * (4 * size + 1));
  for (let y = 0; y < size; y++) pixels.set([red, 50, 80, 255], y * (4 * size + 1) + 1 + 4 * y);
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

const original = firstIcon('lightbulb', '#243e52');
const blue = firstIcon('lightbulb', '#2664d7');
const red = firstIcon('lightbulb', '#d03a54');
const image = { id: 'repere', type: 'image', x: -72, y: 22, w: 60, h: 68, url: original,
  imageAlt: 'Repère', linkUrl: 'https://links.example.test/repere', layer: 5 };
const update = patch => ({ kind: 'update', id: randomUUID(), objectId: image.id, patch });
function color({ revision, objects: [source] }, url = blue) {
  const { x, y, w, h } = source;
  return { ...update({ url }), expectedFrameLayout: { x, y, parentId: null,
    pictogramColor: { w, h, observedRevision: revision, url: source.url } } };
}

async function fixture(t, { restricted = false, previous } = {}) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: restricted });
  const cleanups = [() => database.close(), () => app.close()];
  t.after(async () => { for (const close of cleanups.reverse()) await close(); });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Jo', 'Noa'].map(name => account(app.url, name)));
  const call = async (path, method, body, headers) => {
    const result = await request(app.url, path, { method, body, cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id, ...headers } });
    assert.ok(result.status < 300, result.data?.message);
    return result.data;
  };
  let board;
  if (restricted) {
    const { organization } = await call('/api/organizations', 'POST', { name: 'Recette' });
    const org = '/api/organizations/' + organization.id;
    const { space } = await call(org + '/spaces', 'POST', { name: 'Atelier' });
    const { token } = await call(org + '/invites', 'POST');
    assert.equal((await request(app.url, '/api/organization-invites/redeem', { method: 'POST', cookie: editor.cookie,
      headers: { 'X-Canevif-Account': editor.id }, body: { token } })).status, 200);
    await call('/api/spaces/' + space.id + '/members/' + editor.id, 'PUT', { role: 'editor' });
    const label = { id: 'team', name: 'Interne', description: '', color: 'teal', guidelineUrl: null, restrictReplication: true };
    const { state } = await call(org + '/classification', 'PUT', { expectedVersion: 0, catalog: { labels: [label], defaultId: label.id } });
    await call(org + '/classification/publish', 'POST', { expectedVersion: state.version });
    ({ board } = await call('/api/boards', 'POST', { name: 'Repères', spaceId: space.id }));
  } else {
    ({ board } = await call('/api/boards/import', 'POST', { name: 'Repères', objects: [image] }));
    for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
      await call('/api/boards/' + board.id + '/share', 'POST', { email: member.email, role });
    }
  }
  const base = '/api/boards/' + board.id;
  const scene = () => call(base);
  async function open(actor = editor, query = [['account', actor.id], ['pictogramColors', '1']], url = app.url) {
    const socket = connectBoard(url, board.id, actor.cookie, query);
    cleanups.push(() => socket.close());
    await socket.open;
    const snapshot = await socket.next(message => message.type === 'snapshot');
    const send = (op, predicate = message => message.op?.id === op.id || message.opId === op.id, draftScope = snapshot.draftScope) => {
      socket.send({ type: 'op', op, draftScope });
      return socket.next(predicate);
    };
    return { socket, snapshot, send };
  }
  if (restricted) assert.equal((await (await open(owner)).send({ kind: 'create', id: randomUUID(), object: image })).type, 'op');
  async function openPrevious() {
    const { createCanevifServer } = await import(pathToFileURL(previous).href);
    const old = createCanevifServer({ dbPath: database.path, staticDir: null, secureCookies: false });
    old.server.listen(0, '127.0.0.1');
    await once(old.server, 'listening');
    cleanups.push(() => old.close());
    return open(owner, undefined, 'http://127.0.0.1:' + old.server.address().port);
  }
  return { owner, editor, viewer, open, scene, openPrevious, database: database.path, boardId: board.id,
    tools: (draftScope, active, expectedVersion) => call(base + '/workshop/tools', 'PATCH',
      { active, images: false, drawing: true, draftScope, expectedVersion }),
    crop: (scope, body) => call(base + '/image-crops/' + image.id, body ? 'PUT' : 'GET', body, { 'X-Canevif-Draft-Scope': scope }) };
}

test('la couleur applique seulement le PNG, confirme le rejeu et protège les deux sens de l’historique', async t => {
  const f = await fixture(t);
  const author = await f.open();
  const reader = await f.open(f.viewer, []);
  assert.equal(author.snapshot.pictogramColors, true);
  assert.equal(author.snapshot.iconLibrary, true);
  assert.equal(reader.snapshot.pictogramColors, undefined);
  assert.equal(reader.snapshot.iconLibrary, undefined);
  const before = await f.scene();
  const change = color(before);
  const applied = await author.send(change);
  assert.equal(applied.type, 'op', applied.message);
  assert.equal(applied.revision, before.revision + 1);
  const { expectedFrameLayout, ...visible } = change;
  assert.deepEqual(applied.op, visible);
  assert.deepEqual(await reader.socket.next(message => message.op?.id === change.id), applied);
  assert.equal((await author.send(change, message => message.type === 'ack' && message.opId === change.id)).revision, applied.revision);
  assert.equal((await author.send({ ...change, patch: { url: red } }, message => message.type === 'error' && message.opId === change.id)).code,
    'operation_id_conflict');
  const db = new DatabaseSync(f.database);
  try {
    const payload = db.prepare('SELECT payload FROM board_operations WHERE board_id = ? AND revision = ?').get(f.boardId, applied.revision).payload;
    assert.equal(payload.includes(original), false);
    assert.equal(JSON.parse(payload).expectedFrameLayoutHash.length, 64);
  } finally { db.close(); }
  for (const url of [red, blue, original, blue, red]) {
    const current = await f.scene();
    const result = await author.send(color(current, url));
    assert.equal(result.type, 'op', result.message);
    assert.equal(result.revision, current.revision + 1);
    assert.deepEqual((await f.scene()).objects, [{ ...before.objects[0], url }]);
  }
});

test('la couleur rejette les opérations mal formées, les images corrompues et les commandes hors capacité', async t => {
  const f = await fixture(t);
  const author = await f.open();
  const before = await f.scene();
  for (const query of [[], [['pictogramColors', '1']], [['account', f.editor.id], ['pictogramColors', '1'], ['pictogramColors', '1']]]) {
    const legacy = await f.open(f.editor, query);
    assert.equal(legacy.snapshot.pictogramColors, undefined);
    assert.equal(legacy.snapshot.iconLibrary, undefined);
    assert.equal((await legacy.send(color(before))).code, 'invalid_request');
  }
  const invalid = [original, png(25), firstIcon('heart', '#2664d7'), libraryIcon('lightbulb', '#2664d7'), 'https://example.test/rouge.png', 'data:image/svg+xml;base64,PHN2Zy8+', png(25, 191),
    blue.slice(0, -20) + 'AAAA' + blue.slice(-16), 'data:image/png;base64,' + 'A'.repeat(64000)];
  for (const url of invalid) assert.equal((await author.send(color(before, url))).code, 'invalid_request');
  for (const change of [op => { op.patch.x = 0; }, op => { op.expectedFrameLayout.pictogramColor.extra = 1; },
    op => { op.expectedFrameLayout.pictogramColor.observedRevision = -1; }, op => { op.expectedFrameLayout.parentId = 4; },
    op => { op.expectedFrameLayout.stickySketch = {}; }, op => { op.expectedText = ''; }]) {
    const op = color(before);
    change(op);
    assert.equal((await author.send(op)).code, 'invalid_request');
  }
  const elsewhere = color(before);
  elsewhere.expectedFrameLayout.parentId = 'zone';
  assert.equal((await author.send(elsewhere)).code, 'frame_layout_changed');
  const batch = { type: 'op-batch', id: randomUUID(), draftScope: author.snapshot.draftScope, operations: [color(before)] };
  author.socket.send(batch);
  assert.equal((await author.socket.next(message => message.type === 'batch-error' && message.id === batch.id)).code, 'invalid_request');
  assert.equal((await author.send(color(before), undefined, before.draftScope)).code, 'write_scope_changed');
  assert.deepEqual(await f.scene(), before);
});

test('une icône de la bibliothèque change de couleur ; le serveur refuse un autre dessin ou un identifiant inconnu', async t => {
  const f = await fixture(t);
  const author = await f.open();
  const rocket = libraryIcon('rocket', '#243e52');
  assert.equal((await author.send(update({ url: rocket }))).type, 'op');
  for (const next of ['#2664d7', '#ffffff', '#243e52']) {
    const current = await f.scene();
    const applied = await author.send(color(current, libraryIcon('rocket', next)));
    assert.equal(applied.type, 'op', applied.message);
    assert.deepEqual((await f.scene()).objects, [{ ...current.objects[0], url: libraryIcon('rocket', next) }]);
  }
  const before = await f.scene();
  const green = libraryIcon('rocket', '#087b74');
  const unknown = encodeIcon('fusee-maison', iconPaths.get('rocket'), '#087b74');
  const redrawn = encodeIcon('rocket', iconPaths.get('heart'), '#087b74');
  for (const url of [rocket, unknown, redrawn, libraryIcon('heart', '#087b74'), firstIcon('rocket', '#087b74'), green.slice(0, -8), green + 'AAAA']) {
    assert.equal((await author.send(color(before, url))).code, 'invalid_request');
  }
  assert.deepEqual(await f.scene(), before);
  // Une image qui imite une icône reste une image : elle s’affiche, mais ne se recolore pas.
  assert.equal((await author.send(update({ url: unknown }))).type, 'op');
  const forged = await f.scene();
  for (const url of [green, encodeIcon('fusee-maison', iconPaths.get('rocket'), '#d03a54')]) {
    assert.equal((await author.send(color(forged, url))).code, 'invalid_request');
  }
  assert.deepEqual(await f.scene(), forged);
});

test('la garde compare la boîte, les octets observés et la validité du PNG déjà enregistré', async t => {
  const f = await fixture(t);
  const author = await f.open();
  const before = await f.scene();
  const wrongPosition = color(before);
  wrongPosition.expectedFrameLayout.x += 1;
  assert.equal((await author.send(wrongPosition)).code, 'frame_layout_changed');
  for (const patch of [{ url: red }, { w: 60.5 }, { h: 69 }]) {
    const op = color(before);
    Object.assign(op.expectedFrameLayout.pictogramColor, patch);
    assert.equal((await author.send(op)).code, 'pictogram_changed');
  }
  assert.deepEqual(await f.scene(), before);
  for (const patch of [{ url: png(10, 160) }, { url: original, opacity: 0 }, { opacity: 1, groupId: 'collection' }]) {
    assert.equal((await author.send(update(patch))).type, 'op');
    const changed = await f.scene();
    assert.equal((await author.send(color(changed))).code, 'invalid_request');
    assert.deepEqual(await f.scene(), changed);
  }
});

test('annuler le déplacement puis la couleur préserve un remplacement distant à octets identiques', async t => {
  const f = await fixture(t);
  const author = await f.open();
  const peer = await f.open(f.owner);
  const before = await f.scene();
  const painted = await author.send(color(before));
  const series = { draftScope: author.snapshot.draftScope, revision: painted.revision };
  const expected = await f.scene();
  const state = { ...series, pending: new Map(), pictogramSeries: new Map([[image.id, series]]) };
  async function move(client, patch) {
    const operation = update(patch);
    if (client === author) state.pending.set(operation.id, operation);
    const result = await client.send(operation);
    assert.equal(result.type, 'op', result.message);
    observePictogramCommit(state, result.op, result.revision, result.userId === f.editor.id);
    state.revision = result.revision;
    state.pending.delete(operation.id);
  }
  const undo = () => author.send(color({ ...expected, revision: series.revision }, original));
  await move(author, { x: 120, y: 80 });
  await move(author, { x: image.x, y: image.y });
  const undone = await undo();
  assert.equal(undone.type, 'op', undone.message);
  assert.deepEqual((await f.scene()).objects, before.objects);
  const restored = await author.send(color(await f.scene()));
  state.revision = series.revision = restored.revision;
  await move(author, { x: 120, y: 80 });
  await move(peer, { url: blue });
  await move(author, { x: image.x, y: image.y });
  assert.equal(series.revision, restored.revision + 1);
  assert.equal((await undo()).code, 'pictogram_changed');
  assert.deepEqual((await f.scene()).objects, expected.objects);
});

test('une géométrie non confirmée localement ou une révision manquante ne prolonge pas la série', () => {
  const local = update({ x: 1, y: 2 });
  for (const [received, revision, own, draftScope] of [[local, 2, false, 'a'], [local, 3, true, 'a'], [local, 2, true, 'b'],
    [{ ...local, patch: { x: 9, y: 2 } }, 2, true, 'a'], [update(local.patch), 2, true, 'a']]) {
    const series = { draftScope: 'a', revision: 1 };
    const state = { draftScope, revision: 1, pending: new Map([[local.id, local]]), pictogramSeries: new Map([[image.id, series]]) };
    observePictogramCommit(state, received, revision, own);
    assert.equal(series.revision, 1);
    assert.equal(state.pictogramSeries.size, 0);
  }
});

test('la session doit être encore active dans la transaction d’écriture', async t => {
  const f = await fixture(t);
  const author = await f.open();
  const before = await f.scene();
  const db = new DatabaseSync(f.database);
  try { assert.equal(db.prepare('UPDATE sessions SET expires_at = 0 WHERE user_id = ?').run(f.editor.id).changes, 1); }
  finally { db.close(); }
  assert.equal((await author.send(color(before))).code, 'unauthorized');
  assert.deepEqual(await f.scene(), before);
});

test('après un recadrage défait ou une image entière rendue, l’icône se recolore et garde son original', async t => {
  const f = await fixture(t);
  const editor = await f.open();
  const before = await f.scene();
  const source = await f.crop(before.draftScope);
  await f.crop(before.draftScope, { requestId: randomUUID(), proof: source.proof, crop: source.crop, outputUrl: original });
  const cropped = await f.scene();
  assert.ok((await f.crop(before.draftScope)).version);
  // La vue d’avant le recadrage reste périmée ; la vue courante passe, et l’original suit la couleur.
  assert.equal((await editor.send(color(before))).code, 'pictogram_changed');
  assert.deepEqual(await f.scene(), cropped);
  assert.equal((await editor.send(color(cropped))).type, 'op');
  const stored = await f.crop(before.draftScope);
  assert.equal(stored.originalUrl, blue);
  assert.deepEqual(stored.crop, source.crop);
});

test('un autre éditeur peut changer le libellé mais son remplacement, même identique, devient protégé', async t => {
  const f = await fixture(t);
  const author = await f.open();
  const peer = await f.open(f.owner);
  const before = await f.scene();
  const alt = { ...update({ imageAlt: 'Texte revu' }), expectedImageAlt: image.imageAlt };
  assert.equal((await peer.send(alt)).type, 'op');
  assert.equal((await author.send(color(before))).type, 'op');
  const after = await f.scene();
  assert.equal(after.objects[0].imageAlt, alt.patch.imageAlt);
  for (const patch of [{ url: blue }, { url: red }, { url: blue }, { x: 70 }, { w: 72 }]) {
    const current = await f.scene();
    const inverse = color(current, original);
    assert.equal((await peer.send(update(patch))).type, 'op');
    const changed = await f.scene();
    assert.equal((await author.send(inverse)).code, 'pictogram_changed');
    assert.deepEqual(await f.scene(), changed);
  }
  const current = await f.scene();
  const stale = color(current, original);
  assert.equal((await peer.send({ kind: 'delete', objectId: image.id, id: randomUUID() })).type, 'op');
  assert.equal((await peer.send({ kind: 'create', id: randomUUID(), object: current.objects[0] })).type, 'op');
  assert.equal((await author.send(stale)).code, 'object_replaced');
  assert.equal((await author.send(color({ ...current, revision: current.revision + 20 }, original))).code, 'object_replaced');
  assert.deepEqual((await f.scene()).objects, current.objects);
});

test('un lecteur, une image verrouillée et un atelier sans images interdisent la couleur', async t => {
  const f = await fixture(t);
  const author = await f.open();
  const owner = await f.open(f.owner);
  const reader = await f.open(f.viewer);
  assert.equal((await reader.send(color(owner.snapshot))).code, 'forbidden');
  assert.equal((await owner.send(update({ locked: true }))).type, 'op');
  assert.equal((await author.send(color(await f.scene()))).code, 'object_locked');
  assert.equal((await owner.send(update({ locked: false }))).type, 'op');
  const before = await f.scene();
  await f.tools(before.draftScope, true, 0);
  const refused = color(before);
  assert.equal((await author.send(refused)).code, 'workshop_tool_restricted');
  await f.tools(before.draftScope, false, 1);
  const next = await f.open();
  assert.equal((await next.send(refused)).code, 'workshop_tool_restricted');
  assert.deepEqual((await f.scene()).objects, before.objects);
});

test('la classification réservant la réplication au propriétaire reste opposable à l’éditeur', async t => {
  const f = await fixture(t, { restricted: true });
  const author = await f.open();
  const before = await f.scene();
  assert.equal((await author.send(color(before))).code, 'board_replication_restricted');
  assert.deepEqual(await f.scene(), before);
  assert.equal((await (await f.open(f.owner)).send(color(before))).type, 'op');
});

const previous = process.env.CANEVIF_PICTOGRAM_PREVIOUS_SERVER;
test('la version précédente affiche la couleur confirmée et refuse la garde inconnue', {
  skip: previous ? false : 'Définir CANEVIF_PICTOGRAM_PREVIOUS_SERVER avec le chemin du serveur précédent.',
}, async t => {
  const f = await fixture(t, { previous });
  const author = await f.open();
  assert.equal((await author.send(color(author.snapshot))).type, 'op');
  const before = await f.scene();
  const old = await f.openPrevious();
  assert.equal(old.snapshot.pictogramColors, undefined);
  assert.deepEqual(old.snapshot.objects, before.objects);
  assert.equal((await old.send(color(before, original))).code, 'invalid_request');
  assert.deepEqual(await f.scene(), before);
});

test('une icône rangée dans une zone change de couleur, tant qu’elle y est encore', async t => {
  const f = await fixture(t);
  const author = await f.open();
  const zone = { id: 'zone', type: 'frame', x: -200, y: -100, w: 600, h: 500, text: 'Zone' };
  assert.equal((await author.send({ id: randomUUID(), kind: 'create', object: zone })).type, 'op');
  const joins = parentId => ({ ...update({ frameParentId: parentId }), expectedFrameLayout: { x: image.x, y: image.y, parentId: parentId ? null : zone.id } });
  assert.equal((await author.send(joins(zone.id))).type, 'op');
  const { revision, objects } = await f.scene();
  const inside = color({ revision, objects: objects.filter(({ id }) => id === image.id) });
  inside.expectedFrameLayout.parentId = zone.id;
  const applied = await author.send(inside);
  assert.equal(applied.type, 'op', applied.message);
  assert.equal((await author.send(joins(null))).type, 'op');
  const { revision: later, objects: [...after] } = await f.scene();
  const stale = color({ revision: later, objects: after.filter(({ id }) => id === image.id) }, red);
  stale.expectedFrameLayout.parentId = zone.id;
  assert.equal((await author.send(stale)).code, 'frame_layout_changed');
});
