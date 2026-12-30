import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const secret = 'Budget caché';
const table = value => `canevif/table\n${JSON.stringify([['Poste', 'Montant'], ['Avis', value]])}`;

test('during a private round, a linked grid, subtitles and a prepared area publish nothing', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, reader] = await Promise.all(['Nour', 'Camille'].map(name => account(app.url, name)));
  const call = async (path, method = 'GET', body, user = owner, headers = {}) =>
    request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id, ...headers } });
  const ok = async (promise, status = 200) => {
    const answer = await promise;
    assert.equal(answer.status, status, JSON.stringify(answer.data));
    return answer.data;
  };
  const grid = { id: randomUUID(), type: 'table', x: 0, y: 0, w: 300, h: 150, text: table('Rien') };
  const zone = { id: randomUUID(), type: 'frame', x: 600, y: 0, w: 560, h: 420, text: 'Suite' };
  const source = await ok(call('/api/boards/import', 'POST', { name: 'Origine', objects: [grid] }), 201);
  const target = await ok(call('/api/boards/import', 'POST', { name: 'Atelier', objects: [zone] }), 201);
  const [from, path] = [source, target].map(({ board }) => `/api/boards/${board.id}`);
  for (const board of [from, path]) await ok(call(`${board}/share`, 'POST', { email: reader.email, role: 'viewer' }));
  const { draftScope } = await ok(call(path));
  const scoped = { 'X-Canevif-Draft-Scope': draftScope };

  const copy = randomUUID();
  await ok(call(`${path}/synced-copies`, 'POST', { id: copy, sourceBoardId: source.board.id, sourceObjectId: grid.id, draftScope, x: 0, y: 200 }), 201);
  const linked = `${path}/synced-copies/${copy}?view=table`;
  const readLinked = async () => (await ok(call(linked, 'GET', undefined, reader))).table.text;
  const write = async (value, id = randomUUID()) => {
    const { table: seen } = await ok(call(linked));
    return { id, draftScope, expectedText: seen.text, expectedTableFields: seen.columnFields, text: table(value) };
  };

  const video = Buffer.from('1a45dfa39f4286810142f7810142f2810442f381084282847765626d42878104428581021853806701ffffffffffffff1549a96680', 'hex');
  const upload = await fetch(`${app.url}${path}/attachments/${randomUUID()}`, { method: 'PUT', body: video, headers: { cookie: owner.cookie, origin: app.url,
    'X-Canevif-Account': owner.id, ...scoped, 'Content-Type': 'application/octet-stream', 'X-Canevif-File-Name': 'film.webm' } });
  assert.equal(upload.status, 201);
  const { file } = await upload.json();
  const captions = `${path}/attachment-transcripts/${file.id}`;
  const say = (text, expectedVersion, more) => call(captions, 'PUT', { expectedVersion, cues: [{ startMs: 0, endMs: 900, text }] }, owner, { ...scoped, 'If-Match': `"${file.version}"`, ...more });

  const stage = `${path}/frame-stages/${zone.id}`;
  const prepared = await ok(call(stage));
  const saved = await ok(call(stage, 'PUT', { draftScope, frameRevision: prepared.frameRevision, expectedVersion: null, notes: [secret] }));
  const reveal = { draftScope, frameRevision: saved.frameRevision, expectedVersion: saved.stage.version, operationId: randomUUID() };

  // Hors manche, tout passe : les refus qui suivent viennent bien du mode privé.
  const accepted = await write('Avant');
  await ok(call(linked, 'PATCH', accepted));
  const { transcript } = await ok(say('Avant', null));

  const { round } = await ok(call(`${path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false }));
  const { revision } = await ok(call(path));
  const edit = await write(secret);
  const refused = async (promise, what) => {
    const { status, data } = await promise;
    assert.deepEqual([status, data.code], [409, 'text_private_workshop'], what);
  };
  await refused(call(linked, 'PATCH', edit), 'grille liée');
  await refused(say(secret, transcript.version), 'sous-titres');
  await refused(call(stage, 'POST', reveal), 'zone préparée');
  assert.equal(await readLinked(), table('Avant'));
  assert.equal((await ok(call(captions, 'GET', undefined, reader))).transcript.cues[0].text, 'Avant');
  assert.equal((await ok(call(path))).revision, revision);
  assert.equal((await call(linked, 'PATCH', accepted)).status, 200, 'une réponse perdue avant la manche se redemande');

  await ok(call(`${path}/private-workshop`, 'POST', { action: 'close', roundId: round.id }));
  // La marque du mode compte aussi une fois la manche close.
  const late = await call(linked, 'PATCH', edit, owner, { 'X-Canevif-Private-Round': '1' });
  assert.deepEqual([late.status, late.data.code], [409, 'text_private_workshop']);
  assert.match(late.data.message, /Le mode privé est terminé/u);
  assert.equal(await readLinked(), table('Avant'));
  for (const mark of ['2', '1, 1']) assert.equal((await call(linked, 'PATCH', edit, owner, { 'X-Canevif-Private-Round': mark })).status, 400);
  await refused(say(secret, transcript.version, { 'X-Canevif-Private-Round': '1' }), 'sous-titres');
  await ok(call(linked, 'PATCH', edit));
  await ok(say(secret, transcript.version));
  assert.equal((await ok(call(stage, 'POST', reveal))).receipt.publishedCount, 1, 'rien n’était perdu');
});
