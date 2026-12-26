import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const previousServer = process.env.CANEVIF_HIGHLIGHT_PREVIOUS_SERVER;
const yellow = '#ffe45c';
const flags = [['richText', '1'], ['richTextLists', '1'], ['richTextLinks', '1'], ['richTextShapeLabels', '1'], ['richCopy', '1']];
const format = (basis, ...runs) => ({ version: 1, label: { basis, runs } });
const sticky = (text, x) => ({ id: randomUUID(), type: 'sticky', x, y: 0, w: 160, h: 160, text, color: '#ffe066' });

test('un serveur d’avant sert, modifie et supprime des textes surlignés, puis la nouvelle version retrouve les autres', {
  skip: previousServer ? false : 'Indiquer dans CANEVIF_HIGHLIGHT_PREVIOUS_SERVER le server/index.mjs de 63cd2828 ou e45dd7c.', timeout: 60_000 }, async t => {
  const database = await temporaryDatabase();
  const closers = [];
  t.after(async () => { for (const close of closers.reverse()) await close(); await database.close(); });
  const run = async previous => {
    let app;
    if (previous) {
      const { createCanevifServer } = await import(pathToFileURL(previousServer).href);
      const old = createCanevifServer({ dbPath: database.path, staticDir: null, secureCookies: false, authRateLimit: false });
      old.server.listen(0, '127.0.0.1');
      await once(old.server, 'listening');
      app = { url: `http://127.0.0.1:${old.server.address().port}`, close: () => old.close() };
    } else app = await startServer(database.path);
    let open = true;
    const close = async () => { if (open) { open = false; await app.close(); } };
    closers.push(close);
    return { url: app.url, close };
  };
  let server = await run();
  const owner = await account(server.url, 'Camille');
  const call = (path, method = 'GET', body, headers) => request(server.url, path, { cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id, ...headers } });
  const notes = Object.fromEntries(['intact', 'réécrit', 'gras', 'supprimé', 'déplacé'].map((text, index) => [text, sticky(`${text} un deux`, index * 200)]));
  const { data: { board } } = await call('/api/boards/import', 'POST', { name: 'Retour', objects: Object.values(notes) });
  const path = `/api/boards/${board.id}`;
  const join = async highlights => {
    const peer = connectBoard(server.url, board.id, owner.cookie, [['account', owner.id], ...flags, ...(highlights ? [['richTextHighlights', '1']] : [])]);
    await peer.open;
    const snapshot = await peer.next(({ type }) => type === 'snapshot');
    return { peer, snapshot, formats: new Map((snapshot.textFormats ?? []).map(entry => [entry.objectId, entry.format])), async send(op, type = 'op') {
      const id = randomUUID();
      peer.send({ type, draftScope: snapshot.draftScope, op: { id, ...op } });
      const answer = await peer.next(frame => frame.op?.id === id || frame.opId === id);
      assert.notEqual(answer.type, 'error', `${op.kind} : ${answer.message}`);
      return answer;
    } };
  };
  const rich = async (live, note, seen, next) => live.send({ kind: 'update', objectId: note.id, observedRevision: (await call(path)).data.revision,
    expectedText: note.text, expectedTextFormat: seen, patch: {}, textFormat: next }, 'op-rich-text');
  const marks = note => ({ start: note.text.length - 4, end: note.text.length, highlight: yellow });

  let live = await join(true);
  for (const note of Object.values(notes)) await rich(live, note, null, format(note.text, { start: 0, end: 2, italic: true }, marks(note)));
  const { data: { version } } = await call(`${path}/versions`, 'POST', { name: 'Surlignée' });
  await live.peer.close(); await server.close();

  // Version précédente : aucune ligne masquée visible, tout le reste se lit et se modifie.
  server = await run(true);
  live = await join(true);
  assert.equal(live.snapshot.objects.length, 5);
  assert.equal(live.formats.size, 5);
  assert.doesNotMatch(JSON.stringify(live.snapshot), /highlight/u);
  assert.doesNotMatch(JSON.stringify((await call(path)).data), /highlight/u);
  assert.equal((await call(`${path}/versions/${version.id}`)).status, 200);
  const copied = await call(`${path}/duplicate`, 'POST', { name: 'Copie d’avant' });
  assert.equal(copied.status, 201, JSON.stringify(copied.data));
  const kept = note => format(note.text, { start: 0, end: 2, italic: true });
  await live.send({ kind: 'update', objectId: notes['réécrit'].id, patch: { text: 'tout autre texte' }, expectedText: notes['réécrit'].text, expectedTextFormat: kept(notes['réécrit']), observedRevision: live.snapshot.revision, textFormat: null }, 'op-rich-text');
  await rich(live, notes.gras, kept(notes.gras), format(notes.gras.text, { start: 0, end: 2, bold: true }));
  await live.send({ kind: 'delete', objectId: notes['supprimé'].id });
  await live.send({ kind: 'update', objectId: notes['déplacé'].id, patch: { x: 900 } });
  const seen = (await call(path)).data;
  assert.equal(seen.objects.length, 4);
  await live.peer.close(); await server.close();

  // Remise à niveau : le surlignage tient là où le texte est resté le même.
  server = await run();
  live = await join(true);
  assert.deepEqual((await call(path)).data.objects, seen.objects);
  const read = note => live.formats.get(note.id) ?? null;
  assert.deepEqual(read(notes.intact), format(notes.intact.text, { start: 0, end: 2, italic: true }, marks(notes.intact)));
  assert.deepEqual(read(notes['déplacé']), format(notes['déplacé'].text, { start: 0, end: 2, italic: true }, marks(notes['déplacé'])));
  assert.deepEqual(read(notes.gras), format(notes.gras.text, { start: 0, end: 2, bold: true }, marks(notes.gras)));
  assert.equal(read(notes['réécrit']), null);
  const preview = await call(`${path}/versions/${version.id}`, 'GET', undefined, { 'X-Canevif-Version-Text-Formats': '1', 'X-Canevif-Version-Shape-Labels': '1', 'X-Canevif-Text-Highlights': '1' });
  assert.equal(preview.data.textFormats.filter(entry => JSON.stringify(entry).includes(yellow)).length, 5);
  await rich(live, notes.intact, read(notes.intact), null);
  await live.peer.close(); await server.close();
  const db = new DatabaseSync(database.path);
  try { assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok'); } finally { db.close(); }
});
