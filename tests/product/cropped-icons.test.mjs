import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { zlibSync } from 'fflate';
import { emojiCropOf, emojiIdOf, emojiOriginalOf, emojiSide, encodeEmojiCrop } from '../../server/emojis/image.mjs';
import { bytesOf, chunk, croppedPrefix, drawingOffset, iconCropOf, latin, looksLikeIcon, pictogramColor, pictogramPalette, recolorPictogram } from '../../server/icons/color.mjs';
import { cropRows, iconRows } from '../../server/icons/drawing.mjs';
import { iconPathsAnswer } from '../../server/icons/http.mjs';
import { iconPaths } from '../../server/icons/library.mjs';
import { croppedIconDrawing, encodeCroppedIcon } from '../../server/icons/png.mjs';
import { creationTool } from '../../server/participant-tools.mjs';
import { isPictogram, pictogramFrame, recolorsPictogram } from '../../server/pictogram-png.mjs';
import { drawPdfIcons } from '../../src/icon-library/pdf-icons.ts';
import { loadPlacedIcons, placedIcon, sharpSource, wholeIconPlace } from '../../src/icon-library/placed-icons.ts';
import { firstIcon, libraryIcon } from '../support/icons.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const ink = '#243e52', blue = '#2664d7';
const region = { left: 54, top: 70, width: 84, height: 52 };
const cropped = (id, color = ink, crop = region) => encodeCroppedIcon(id, iconPaths.get(id), color, crop);
/** Une image au format d’une icône recadrée, avec des pixels ou un cadrage choisis. */
const forge = (id, { left, top, width, height }, pixels) => croppedPrefix(width, height) + pictogramPalette(ink) + croppedIconDrawing(id, { left, top }, pixels);

test('une icône recadrée dit ce qu’elle montre, se recolore et retrouve l’icône entière', () => {
  for (const [id, crop] of [['rocket', region], ['star', { left: 191, top: 0, width: 1, height: 1 }], ['square', { left: 3, top: 0, width: 189, height: 192 }],
    ['chart-column', { left: 0, top: 0, width: 192, height: 7 }]]) {
    const url = cropped(id, ink, crop);
    assert.deepEqual(iconCropOf(url), { id, ...crop });
    assert.equal(pictogramColor(url), ink);
    assert.ok(isPictogram(url));
    assert.equal(recolorPictogram(url, blue), cropped(id, blue, crop));
    assert.ok(recolorsPictogram(url, cropped(id, blue, crop)));
    assert.deepEqual(pictogramFrame(url), { originalUrl: libraryIcon(id, ink), sourceWidth: 192, sourceHeight: 192, ...crop });
    assert.equal(creationTool({ type: 'image', url }), 'icons');
  }
});

test('un cadrage inventé, d’autres pixels ou un bloc de plus ne passent pas pour une icône', () => {
  const rows = cropRows(iconRows(iconPaths.get('rocket')), region), pixels = zlibSync(rows);
  assert.ok(isPictogram(forge('rocket', region, pixels)));
  const retouched = rows.slice();
  retouched[20 * 43 + 9] ^= 0x10;
  const url = cropped('rocket');
  for (const forged of [forge('rocket', region, zlibSync(retouched)), forge('rocket', { ...region, left: 55 }, pixels), forge('star', region, pixels),
    forge('icone-inconnue', region, pixels), forge('rocket', region, zlibSync(new Uint8Array(3_000_000))), forge('rocket', region, zlibSync(rows.subarray(1))),
    forge('rocket', region, Uint8Array.from([...pixels, 1, 2, 3])), forge('rocket', region, new Uint8Array()), url.slice(0, -4) + 'AAAA', url + 'AAAA', url.slice(0, -8)]) {
    assert.equal(isPictogram(forged), false);
    assert.equal(pictogramFrame(forged), undefined);
  }
  // Hors de l’icône, ou à la taille d’une icône entière : le format lui-même est refusé.
  for (const crop of [{ ...region, left: 109 }, { ...region, top: 141 }, { left: 0, top: 0, width: 193, height: 10 }, { left: 0, top: 0, width: 0, height: 10 }, { left: 0, top: 0, width: 192, height: 192 }]) {
    assert.equal(iconCropOf(forge('rocket', crop, pixels)), undefined);
  }
  for (const other of [undefined, null, '', 'data:image/png;base64,AAAA', libraryIcon('rocket', ink)]) assert.equal(iconCropOf(other), undefined);
  assert.equal(looksLikeIcon(libraryIcon('rocket', ink)), true);
  // La couleur ne change ni l’icône ni le cadrage.
  for (const next of [cropped('star', blue), cropped('rocket', blue, { ...region, left: 55 }), libraryIcon('rocket', blue), firstIcon('rocket', blue)]) assert.equal(recolorsPictogram(url, next), false);
  assert.equal(recolorsPictogram(libraryIcon('rocket', ink), cropped('rocket', blue)), false);
});

test('la page ne trace une icône recadrée que si l’image montre bien cette partie', async () => {
  const { fetch } = globalThis;
  globalThis.fetch = async path => new Response(iconPathsAnswer(new URL(path, 'http://canevif.test')).body);
  try {
    const url = cropped('anchor'), other = cropped('anchor', blue, { ...region, width: 60, height: 90 });
    const forged = forge('anchor', { ...region, left: 40 }, zlibSync(cropRows(iconRows(iconPaths.get('anchor')), region)));
    await loadPlacedIcons([url, other, forged].map(source => ({ type: 'image', url: source })));
    assert.deepEqual(placedIcon(url).crop, { id: 'anchor', ...region });
    assert.equal(placedIcon(other).crop.height, 90);
    assert.equal(placedIcon(forged), undefined);
    assert.equal(sharpSource(forged), forged);
    const source = decodeURIComponent(sharpSource(url));
    assert.match(source, /width="84" height="52" viewBox="6\.75 8\.75 10\.5 6\.5"/u);
    assert.deepEqual(wholeIconPlace(placedIcon(url), 100, 200, 168), { x: -8, y: 60, side: 384 });
  } finally { globalThis.fetch = fetch; }
});

test('dans un PDF, l’icône recadrée reste un tracé, limité à la partie gardée', () => {
  const calls = [];
  const pdf = new Proxy({}, { get: (_, name) => (...values) => { calls.push([name, ...values.map(value => typeof value === 'number' ? Math.round(value * 1e6) / 1e6 : value)]); } });
  drawPdfIcons(pdf, [{ id: 'a', d: 'M12 0h12', color: ink, x: 0, y: 0, side: 48, angle: 0, clip: { x: 10, y: 20, width: 20, height: 10 } }], { x: 0, y: 0 }, 1);
  assert.deepEqual(calls.map(([name]) => name), ['saveGraphicsState', 'moveTo', 'lineTo', 'lineTo', 'lineTo', 'close', 'clip', 'discardPath',
    'setLineWidth', 'setLineCap', 'setLineJoin', 'setDrawColor', 'moveTo', 'lineTo', 'stroke', 'restoreGraphicsState']);
  assert.deepEqual(calls.slice(1, 5), [['moveTo', 10, 20], ['lineTo', 30, 20], ['lineTo', 30, 30], ['lineTo', 10, 30]]);
  assert.deepEqual(calls.slice(12, 14), [['moveTo', 24, 0], ['lineTo', 48, 0]]);
});

/** Un PNG de cette taille ; ses pixels n’importent pas, le serveur ne les dessine pas. */
function emojiPng(width, height, ...tags) {
  const size = Uint8Array.of(0, 0, 0, width, 0, 0, 0, height, 8, 6, 0, 0, 0);
  return 'data:image/png;base64,' + btoa('\x89PNG\r\n\x1a\n' + [chunk('IHDR', size), ...tags, chunk('IDAT', zlibSync(new Uint8Array(height * (4 * width + 1)))),
    chunk('IEND', new Uint8Array())].map(latin).join(''));
}
const emoji = id => emojiPng(emojiSide, emojiSide, chunk('tEXt', bytesOf('Emoji\0' + id)));
const face = { left: 20, top: 30, width: 60, height: 40 };

test('un émoji recadré porte son identifiant, son cadrage et son image entière', () => {
  for (const id of ['1f600', '1f9d1-1f3fe-200d-1f91d-200d-1f9d1-1f3fe']) {
    const whole = emoji(id), url = encodeEmojiCrop(emojiPng(60, 40), whole, face);
    assert.deepEqual(emojiCropOf(url), { id, ...face });
    assert.equal(emojiOriginalOf(url), whole);
    assert.equal(emojiIdOf(url), undefined, 'une version précédente y voit une image ordinaire');
  }
  assert.equal(emojiCropOf(emoji('1f600')), undefined);
  assert.equal(emojiCropOf(encodeEmojiCrop(emojiPng(60, 40), emoji('1f600'), { left: 90, top: 0 })), undefined);
  assert.equal(encodeEmojiCrop(emojiPng(60, 40), libraryIcon('rocket', ink), face), undefined);
  // L’image entière d’un autre émoji n’est pas rendue.
  const text = value => chunk('tEXt', bytesOf(value));
  const swapped = emojiPng(60, 40, text('Emoji\x001f600'), text('Crop\x0020,30'), chunk('caNv', bytesOf(atob(emoji('1f601').split(',')[1]))));
  assert.deepEqual(emojiCropOf(swapped), { id: '1f600', ...face });
  assert.equal(emojiOriginalOf(swapped), undefined);
});

async function fixture(t, url) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const cleanups = [() => database.close(), () => app.close()];
  t.after(async () => { for (const close of cleanups.reverse()) await close(); });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Jo', 'Noa'].map(name => account(app.url, name)));
  const call = (user, path, method, body, headers) => request(app.url, path, { method, body, cookie: user.cookie, headers: { 'X-Canevif-Account': user.id, ...headers } });
  const image = { id: 'repere', type: 'image', x: 0, y: 0, w: 192, h: 192, url };
  const { data: { board } } = await call(owner, '/api/boards/import', 'POST', { name: 'Recadrage', objects: [image, { ...image, id: 'autre', x: 400 }] });
  const base = '/api/boards/' + board.id;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) await call(owner, base + '/share', 'POST', { email: member.email, role });
  const { data: { draftScope } } = await call(editor, base);
  const scene = async () => (await call(owner, base)).data;
  const object = async () => (await scene()).objects.find(({ id }) => id === image.id);
  const crops = (body, user = editor) => call(user, base + '/image-crops/' + image.id, body ? 'PUT' : 'GET', body, { 'X-Canevif-Draft-Scope': draftScope });
  const crop = async (kept, outputUrl, user) => crops({ requestId: randomUUID(), proof: (await crops()).data.proof ?? '0'.repeat(64), crop: kept, outputUrl }, user);
  const step = (action, previousId) => crops({ requestId: randomUUID(), action, previousId });
  async function open(user) {
    const socket = connectBoard(app.url, board.id, user.cookie, [['account', user.id], ['pictogramColors', '1']]);
    cleanups.push(() => socket.close());
    await socket.open;
    const snapshot = await socket.next(message => message.type === 'snapshot');
    return { snapshot, send(op) {
      const operation = { id: randomUUID(), ...op };
      socket.send({ type: 'op', op: operation, draftScope: snapshot.draftScope });
      return socket.next(message => message.op?.id === operation.id || message.opId === operation.id);
    } };
  }
  const update = patch => ({ kind: 'update', objectId: image.id, patch });
  const paint = async next => {
    const { revision, objects } = await scene();
    const { x, y, w, h, url: current } = objects.find(({ id }) => id === image.id);
    return { ...update({ url: next }), expectedFrameLayout: { x, y, parentId: null, pictogramColor: { w, h, observedRevision: revision, url: current } } };
  };
  return { database: database.path, owner, editor, viewer, call, base, draftScope, scene, object, crops, crop, step, open, update, paint };
}

test('recadrer, recolorer, puis tout défaire et refaire : chaque étape revient exactement', async t => {
  const f = await fixture(t, libraryIcon('rocket', ink));
  const editor = await f.open(f.editor);
  assert.equal(editor.snapshot.croppedIcons, true);
  const start = await f.object();
  const first = await f.crop(region, cropped('rocket'));
  assert.equal(first.status, 200, first.data?.message);
  const kept = await f.object();
  assert.deepEqual([kept.x, kept.y, kept.w, kept.h, kept.url], [54, 70, 84, 52, cropped('rocket')]);

  assert.equal((await editor.send(await f.paint(cropped('rocket', blue)))).type, 'op');
  assert.deepEqual(await f.object(), { ...kept, url: cropped('rocket', blue) });
  // L’original suit la couleur : un nouveau recadrage part de l’icône entière.
  const source = (await f.crops()).data;
  assert.equal(source.originalUrl, libraryIcon('rocket', blue));
  assert.deepEqual(source.crop, region);
  assert.ok(source.version, 'l’original reste enregistré, pour une version précédente aussi');

  assert.equal((await editor.send(await f.paint(cropped('rocket')))).type, 'op');
  const undone = await f.step('undo', first.data.receipt.requestId);
  assert.equal(undone.status, 200, undone.data?.message);
  assert.deepEqual(await f.object(), start);
  const redone = await f.step('redo', undone.data.receipt.requestId);
  assert.equal(redone.status, 200, redone.data?.message);
  assert.deepEqual(await f.object(), kept);
  assert.equal((await editor.send(await f.paint(cropped('rocket', blue)))).type, 'op');

  // Une étape dont l’image a changé entre-temps ne se défait pas.
  assert.equal((await f.step('undo', redone.data.receipt.requestId)).data.code, 'image_crop_changed');
  const whole = await f.crop({ left: 0, top: 0, width: 192, height: 192 }, libraryIcon('rocket', blue));
  assert.equal(whole.status, 200, whole.data?.message);
  assert.deepEqual(await f.object(), { ...start, url: libraryIcon('rocket', blue) });
  const back = await f.step('undo', whole.data.receipt.requestId);
  assert.equal(back.status, 200, back.data?.message);
  assert.deepEqual(await f.object(), { ...kept, url: cropped('rocket', blue) });
});

test('une image réécrite par une autre personne, même à l’identique, protège son travail d’une annulation', async t => {
  const url = cropped('rocket');
  for (const intrusion of [
    async (f, owner) => { await owner.send(f.update({ url })); },
    async (f, owner, paint) => { await owner.send(f.update({ url: cropped('rocket', blue) })); await owner.send(f.update({ url })); await paint(cropped('rocket', blue)); await paint(url); },
  ]) {
    const f = await fixture(t, libraryIcon('rocket', ink));
    const [editor, owner] = [await f.open(f.editor), await f.open(f.owner)];
    const paint = async next => assert.equal((await editor.send(await f.paint(next))).type, 'op');
    const first = await f.crop(region, url);
    await paint(cropped('rocket', blue));
    await paint(url);
    await intrusion(f, owner, paint);
    const before = await f.object();
    assert.equal(before.url, url);
    const refused = await f.step('undo', first.data.receipt.requestId);
    assert.deepEqual([refused.status, refused.data.code], [409, 'image_crop_changed']);
    assert.deepEqual(await f.object(), before);
  }
});

const previous = process.env.CANEVIF_PICTOGRAM_PREVIOUS_SERVER;
test('la version précédente retrouve l’icône entière, dans sa couleur, d’une icône recadrée puis recolorée', {
  skip: previous ? false : 'Définir CANEVIF_PICTOGRAM_PREVIOUS_SERVER avec le chemin du serveur précédent.',
}, async t => {
  const f = await fixture(t, libraryIcon('rocket', ink));
  const editor = await f.open(f.editor);
  await f.crop(region, cropped('rocket'));
  assert.equal((await editor.send(await f.paint(cropped('rocket', blue)))).type, 'op');
  const { createCanevifServer } = await import(pathToFileURL(previous).href);
  const old = createCanevifServer({ dbPath: f.database, staticDir: null, secureCookies: false });
  old.server.listen(0, '127.0.0.1');
  await once(old.server, 'listening');
  t.after(() => old.close());
  const kept = await request('http://127.0.0.1:' + old.server.address().port, f.base + '/image-crops/repere', { cookie: f.editor.cookie,
    headers: { 'X-Canevif-Account': f.editor.id, 'X-Canevif-Draft-Scope': f.draftScope } });
  assert.equal(kept.status, 200, kept.data?.message);
  assert.deepEqual([kept.data.originalUrl, kept.data.crop], [libraryIcon('rocket', blue), region]);
});

test('la copie d’une icône ou d’un émoji recadré retrouve son image entière', async t => {
  const smile = encodeEmojiCrop(emojiPng(60, 40), emoji('1f600'), face);
  for (const [url, originalUrl, crop] of [[cropped('rocket'), libraryIcon('rocket', ink), region], [smile, emoji('1f600'), face]]) {
    const f = await fixture(t, url);
    const source = (await f.crops()).data;
    assert.deepEqual([source.originalUrl, source.crop, source.version], [originalUrl, crop, null]);
    const before = await f.object();
    const whole = await f.crop({ left: 0, top: 0, width: source.pixelWidth, height: source.pixelHeight }, originalUrl);
    assert.equal(whole.status, 200, whole.data?.message);
    assert.equal((await f.object()).url, originalUrl);
    assert.equal((await f.step('undo', whole.data.receipt.requestId)).status, 200);
    assert.deepEqual(await f.object(), before);
  }
});

test('une image forgée reste une image : elle ne se recolore pas et n’invente pas d’original', async t => {
  const forged = forge('rocket', region, zlibSync(new Uint8Array(52 * 43)));
  const f = await fixture(t, forged);
  const editor = await f.open(f.editor);
  const source = (await f.crops()).data;
  assert.deepEqual([source.originalUrl, source.pixelWidth, source.pixelHeight], [forged, 84, 52]);
  assert.equal((await editor.send(await f.paint(recolorPictogram(forged, blue)))).code, 'invalid_request');
  assert.equal((await f.object()).url, forged);
});

test('le serveur refuse un recadrage qui ment sur l’icône, la partie, la couleur ou l’émoji', async t => {
  const f = await fixture(t, libraryIcon('rocket', ink));
  const before = await f.object();
  const lies = [[region, cropped('star')], [region, cropped('rocket', blue)], [{ ...region, left: 55 }, cropped('rocket')],
    [region, forge('rocket', region, zlibSync(new Uint8Array(52 * 43)))], [{ ...face }, encodeEmojiCrop(emojiPng(60, 40), emoji('1f600'), face)]];
  for (const [kept, url] of lies) {
    const refused = await f.crop(kept, url);
    assert.deepEqual([refused.status, refused.data.code], [400, 'image_crop_bitmap_mismatch']);
  }
  assert.deepEqual(await f.object(), before);
  const g = await fixture(t, emoji('1f600'));
  const lie = await g.crop(face, encodeEmojiCrop(emojiPng(60, 40), emoji('1f601'), face));
  assert.deepEqual([lie.status, lie.data.code], [400, 'image_crop_bitmap_mismatch']);
  assert.equal((await g.crop(face, encodeEmojiCrop(emojiPng(60, 40), emoji('1f600'), face))).status, 200);
  // Une page d’une version précédente envoie l’image seule : elle passe, comme avant.
  const h = await fixture(t, emoji('1f600'));
  assert.equal((await h.crop(face, emojiPng(60, 40))).status, 200);
});

test('lecteur, verrou et atelier sans images : ni recadrage ni couleur d’une icône recadrée', async t => {
  const f = await fixture(t, cropped('rocket'));
  const [editor, owner, viewer] = [await f.open(f.editor), await f.open(f.owner), await f.open(f.viewer)];
  const small = { left: 60, top: 80, width: 40, height: 30 };
  const attempt = user => f.crop(small, cropped('rocket', ink, small), user);
  assert.equal((await viewer.send(await f.paint(cropped('rocket', blue)))).code, 'forbidden');
  assert.equal((await attempt(f.viewer)).status, 403);
  await owner.send(f.update({ locked: true }));
  assert.equal((await editor.send(await f.paint(cropped('rocket', blue)))).code, 'object_locked');
  assert.equal((await attempt(f.editor)).data.code, 'object_locked');
  await owner.send(f.update({ locked: false }));
  const { data: { draftScope } } = await f.call(f.owner, f.base);
  await f.call(f.owner, f.base + '/workshop/tools', 'PATCH', { active: true, images: false, drawing: true, draftScope, expectedVersion: 0 });
  assert.equal((await editor.send(await f.paint(cropped('rocket', blue)))).code, 'workshop_tool_restricted');
  assert.equal((await attempt(f.editor)).data.code, 'workshop_tool_restricted');
  assert.equal((await f.object()).url, cropped('rocket'));
});
