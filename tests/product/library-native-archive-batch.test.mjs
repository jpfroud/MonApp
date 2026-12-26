import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const boardsPath = '/api/boards';
const batchPath = boardsPath + '/native-archive-batch';
const sameName = 'Sprint équipe';
const note = { id: 'repere', type: 'sticky', text: 'Plan cuivre', x: -18, y: 28, w: 130, h: 84, color: '#bde9e1' };
const textFormats = [{ objectId: note.id, format: { version: 1, label: { basis: note.text,
  runs: [{ start: 5, end: 11, bold: true, link: 'https://archive.example.test/plan' }] } } }];

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, editor] = await Promise.all(['Lou Sauvegarde', 'Iris Sauvegarde'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path, {
    cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id },
  });
  const submit = (actor, body) => call(actor, boardsPath + '/import', 'POST', body);
  const scene = { objects: [note], textFormats, gridAreas: [] };
  const [source, other] = await Promise.all([
    submit(owner, { format: 'canevif-board', version: 3, name: sameName, scene }),
    submit(owner, { name: sameName, objects: [{ ...note, text: 'Plan cobalt' }] }),
  ]);
  assert.equal(source.status, 201, source.data?.message);
  assert.equal(other.status, 201, other.data?.message);
  const first = source.data.board.id;
  const second = other.data.board.id;
  const batch = (actor, body, pin = actor?.id) => fetch(app.url + batchPath, {
    method: 'POST', signal: AbortSignal.timeout(6000),
    headers: { 'Content-Type': 'application/json', ...(actor && { Cookie: actor.cookie }),
      ...(pin == null ? {} : { 'X-Canevif-Account': pin }) },
    body: JSON.stringify(body),
  });
  const grant = (boardId) => call(owner, boardsPath + '/' + boardId + '/share', 'POST', { email: editor.email, role: 'editor' });
  const revoke = (boardId) => call(owner, boardsPath + '/' + boardId + '/share?email=' + encodeURIComponent(editor.email), 'DELETE');
  function exceedObjectCap(boardId) {
    const sql = new DatabaseSync(database.path);
    try {
      const result = sql.prepare(`WITH RECURSIVE sequence(n) AS (
        SELECT 1 UNION ALL SELECT n + 1 FROM sequence WHERE n < 10000
      )
      INSERT INTO board_objects (board_id, id, payload, created_revision)
      SELECT ?, 'supplement-' || n, json_set(?, '$.id', 'supplement-' || n), 0 FROM sequence`)
        .run(boardId, JSON.stringify(note));
      assert.equal(result.changes, 10000);
    } finally { sql.close(); }
  }
  function rename(boardId, name) {
    const sql = new DatabaseSync(database.path);
    try { sql.prepare('UPDATE boards SET name = ? WHERE id = ?').run(name, boardId); } finally { sql.close(); }
  }
  return { owner, editor, first, second, call, submit, batch, grant, revoke, exceedObjectCap, rename };
}

async function refused(response, status, code) {
  assert.match(response.headers.get('content-type'), /^application\/json\b/u);
  assert.equal(response.headers.get('content-disposition'), null);
  const data = await response.json();
  assert.equal(response.status, status, data.message);
  if (code) assert.equal(data.code, code);
  return data;
}

test('library batch saves ordered, distinct v3 archives for homonymous boards and reimports them', async t => {
  const f = await fixture(t);
  const library = await f.call(f.owner, boardsPath);
  assert.equal(library.status, 200);
  assert.equal(library.data.nativeArchiveBatch, true);
  const response = await f.batch(f.owner, { boardIds: [f.second, f.first] });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^application\/zip\b/u);
  assert.match(response.headers.get('content-disposition'), /sauvegardes-canevif\.zip/u);
  const entries = Object.entries(unzipSync(new Uint8Array(await response.arrayBuffer())));
  assert.equal(entries.length, 2);
  assert.match(entries[0][0], /^01[^\d].+\.json$/u);
  assert.match(entries[1][0], /^02[^\d].+\.json$/u);
  assert.equal(entries[0][0].slice(2), entries[1][0].slice(2));
  const exports = entries.map(([, bytes]) => JSON.parse(strFromU8(bytes)));
  assert.deepEqual(exports.map(({ format, version, name }) => [format, version, name]),
    [['canevif-board', 3, sameName], ['canevif-board', 3, sameName]]);
  assert.deepEqual(exports.map(({ scene }) => scene.objects[0].text), ['Plan cobalt', note.text]);
  assert.deepEqual(exports[1].scene.textFormats, textFormats);
  for (const archive of exports) {
    for (const privateField of ['members', 'organizationId', 'draftScope', 'ownerId']) {
      assert.equal(Object.hasOwn(archive, privateField) || Object.hasOwn(archive.scene, privateField), false);
    }
    const restored = await f.submit(f.owner, archive);
    assert.equal(restored.status, 201, restored.data?.message);
    const copyId = restored.data.board.id;
    assert.ok(![f.first, f.second].includes(copyId));
    const copy = await f.call(f.owner, boardsPath + '/' + copyId);
    assert.deepEqual(copy.data.objects, archive.scene.objects);
  }
});

test('one inaccessible, revoked, or private workshop board rejects the entire archive batch', async t => {
  const f = await fixture(t);
  const all = { boardIds: [f.first, f.second] };
  await refused(await f.batch(undefined, all), 401);
  await refused(await f.batch(f.owner, all, null), 403);
  await refused(await f.batch(f.owner, all, f.editor.id), 403);
  for (const body of [
    { boardIds: [f.first] }, { boardIds: [f.first, f.first] },
    { boardIds: Array.from({ length: 11 }, () => randomUUID()) }, { ...all, extra: true },
  ]) await refused(await f.batch(f.owner, body), 400, 'invalid_request');

  assert.equal((await f.grant(f.first)).status, 200);
  const denied = await refused(await f.batch(f.editor, all), 403, 'native_archive_batch_forbidden');
  const unknown = await refused(await f.batch(f.editor, { boardIds: [f.first, randomUUID()] }), 403, 'native_archive_batch_forbidden');
  assert.deepEqual(denied, unknown);
  assert.equal((await f.grant(f.second)).status, 200);
  const allowed = await f.batch(f.editor, all);
  assert.equal(allowed.status, 200);
  await allowed.arrayBuffer();

  const round = await f.call(f.owner, boardsPath + '/' + f.second + '/private-workshop', 'POST',
    { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  assert.deepEqual(await refused(await f.batch(f.editor, all), 403, 'native_archive_batch_forbidden'), denied);
  assert.equal((await f.call(f.owner, boardsPath + '/' + f.second + '/private-workshop', 'POST',
    { action: 'close', roundId: round.data.round.id })).status, 200);
  assert.equal((await f.revoke(f.second)).status, 200);
  assert.deepEqual(await refused(await f.batch(f.editor, all), 403, 'native_archive_batch_forbidden'), denied);
});

test('an oversized selected board returns a bounded error before downloading any archive', async t => {
  const f = await fixture(t);
  f.exceedObjectCap(f.second);
  await refused(await f.batch(f.owner, { boardIds: [f.first, f.second] }), 413, 'native_archive_batch_too_large');
});

test('classification preserves the owner’s archive and rejects a mixed selection for a member', async t => {
  const f = await fixture(t);
  const ownerCall = (path, method, body) => f.call(f.owner, path, method, body);
  const { organization } = (await ownerCall('/api/organizations', 'POST', { name: 'Archives de recette' })).data;
  const org = '/api/organizations/' + organization.id;
  const { space } = (await ownerCall(org + '/spaces', 'POST', { name: 'Espace privé' })).data;
  const { token } = (await ownerCall(org + '/invites', 'POST')).data;
  assert.equal((await f.call(f.editor, '/api/organization-invites/redeem', 'POST', { token })).status, 200);
  const category = { id: 'interne', name: 'Interne', description: '', color: 'teal', guidelineUrl: null, restrictReplication: true };
  const { state } = (await ownerCall(org + '/classification', 'PUT', {
    expectedVersion: 0, catalog: { labels: [category], defaultId: category.id },
  })).data;
  assert.equal((await ownerCall(org + '/classification/publish', 'POST', { expectedVersion: state.version })).status, 200);
  const name = '../CON / plan \u202e';
  const { board } = (await ownerCall(boardsPath, 'POST', { name: 'Nom ancien', spaceId: space.id })).data;
  // Un nom trompeur ne s’écrit plus ; ceux d’avant la règle restent en base et doivent donner un nom de fichier sûr.
  f.rename(board.id, name);
  assert.equal((await f.grant(f.first)).status, 200);
  assert.equal((await ownerCall(boardsPath + '/' + board.id + '/share', 'POST', { email: f.editor.email, role: 'viewer' })).status, 200);
  assert.equal((await f.call(f.editor, boardsPath + '/' + board.id)).status, 200);
  const selection = { boardIds: [board.id, f.first] };
  await refused(await f.batch(f.editor, selection), 403, 'native_archive_batch_forbidden');
  const allowed = await f.batch(f.owner, selection);
  assert.equal(allowed.status, 200);
  const [entry] = Object.entries(unzipSync(new Uint8Array(await allowed.arrayBuffer())));
  assert.match(entry[0], /^01 - .+\.canevif\.json$/u);
  assert.doesNotMatch(entry[0], /[/\\\p{C}]/u);
  assert.equal(JSON.parse(strFromU8(entry[1])).name, name);
});
