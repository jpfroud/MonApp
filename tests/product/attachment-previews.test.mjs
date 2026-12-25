import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const pdf = Buffer.from('%PDF-1.4\nDocument de recette\n%%EOF\n');
/** Plus petit JPEG de base : 1 sur 1. */
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64');

test('the first page of a PDF follows the rights of its file, and leaves with it', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, editor, reader, stranger] = await Promise.all(['Propriétaire', 'Édition', 'Lecture', 'Dehors'].map(name => account(app.url, name)));
  const call = (path, method, body, actor = owner) => request(app.url, path, { method, body, cookie: actor.cookie });
  const { data: { board } } = await call('/api/boards', 'POST', { name: 'Vignettes' });
  const path = `/api/boards/${board.id}`;
  for (const [actor, role] of [[editor, 'editor'], [reader, 'viewer']]) assert.equal((await call(`${path}/share`, 'POST', { email: actor.email, role })).status, 200);

  const raw = (target, method, { actor = owner, body, headers = {} } = {}) => fetch(`${app.url}${target}`, { method, body,
    headers: { Cookie: actor.cookie, 'X-Canevif-Account': actor.id, ...headers }, signal: AbortSignal.timeout(5000) });
  const scopeOf = async (actor, target = path) => (await call(target, 'GET', undefined, actor)).data.draftScope ?? randomUUID();
  async function upload(name, bytes) {
    const id = randomUUID();
    const response = await raw(`${path}/attachments/${id}`, 'PUT', { body: bytes, headers: { 'X-Canevif-Draft-Scope': await scopeOf(owner),
      'X-Canevif-File-Name': encodeURIComponent(name), 'Content-Type': 'application/octet-stream' } });
    assert.equal(response.status, 201);
    await response.arrayBuffer();
    return id;
  }
  async function draw(id, { actor = owner, body = jpeg, version = 1 } = {}) {
    const response = await raw(`${path}/attachment-previews/${id}`, 'PUT', { actor, body,
      headers: { 'X-Canevif-Draft-Scope': await scopeOf(actor), 'If-Match': `"${version}"`, 'Content-Type': 'application/octet-stream' } });
    await response.arrayBuffer();
    return response.status;
  }
  async function look(id, actor = owner, target = path) {
    const response = await raw(`${target}/attachment-previews/${id}`, 'GET', { actor });
    return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) };
  }

  const file = await upload('Plan.pdf', pdf);
  const note = await upload('Note.txt', Buffer.from('Texte'));
  assert.equal((await look(file)).status, 404);
  for (const [status, id, options] of [[403, file, { actor: reader }], [404, file, { actor: stranger }], [409, file, { version: 2 }], [415, note, {}], [404, randomUUID(), {}]]) {
    assert.equal(await draw(id, options), status);
  }
  for (const body of [Buffer.from('<svg onload="alert(1)"/>'), Buffer.concat([jpeg, Buffer.from('<script>')]), pdf]) assert.equal(await draw(file, { body }), 400);
  assert.ok([400, 413].includes(await draw(file, { body: Buffer.alloc(96 * 1024 + 1) })));

  // Pendant une manche privée, une vignette pourrait montrer autre chose que son fichier : elle attend la fin.
  assert.equal((await call(`${path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false })).status, 200);
  assert.equal(await draw(file, { actor: editor }), 409);
  assert.equal((await look(file)).status, 404);
  const { round } = (await call(`${path}/private-workshop`)).data;
  assert.equal((await call(`${path}/private-workshop`, 'POST', { action: 'close', roundId: round.id })).status, 200);

  assert.equal(await draw(file, { actor: editor }), 201);
  assert.equal(await draw(file), 200);
  const seen = await look(file, reader);
  assert.equal(seen.status, 200);
  assert.deepEqual(seen.bytes, jpeg);
  assert.equal(seen.headers.get('content-type'), 'image/jpeg');
  assert.equal(seen.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await look(file, stranger)).status, 404);
  assert.equal((await fetch(`${app.url}${path}/attachment-previews/${file}`)).status, 401);
  // La vignette n’est pas un objet du tableau.
  assert.deepEqual((await call(path)).data.objects, []);

  const copy = await call(`${path}/duplicate`, 'POST', { name: 'Copie' });
  assert.equal(copy.status, 201);
  const copyPath = `/api/boards/${copy.data.board.id}`;
  const { files } = await (await raw(`${copyPath}/attachments`, 'GET')).json();
  const copied = files.find(({ name }) => name === 'Plan.pdf');
  assert.equal(copied.preview, true);
  assert.deepEqual((await look(copied.id, owner, copyPath)).bytes, jpeg);
  assert.equal((await look(file, owner, copyPath)).status, 404);

  // Un membre retiré n’a plus ni le fichier ni sa première page, même par leur adresse.
  assert.equal((await call(`${path}/share?email=${encodeURIComponent(reader.email)}`, 'DELETE')).status, 200);
  assert.equal((await look(file, reader)).status, 404);
  assert.equal((await raw(`${path}/attachments/${file}`, 'GET', { actor: reader })).status, 404);

  const removed = await raw(`${path}/attachments/${file}`, 'DELETE', { headers: { 'X-Canevif-Draft-Scope': await scopeOf(owner), 'If-Match': '"1"' } });
  assert.equal(removed.status, 200);
  assert.equal((await look(file)).status, 404);
  const restored = await raw(`${path}/attachments/${file}`, 'PATCH', { body: JSON.stringify({ action: 'restore' }),
    headers: { 'X-Canevif-Draft-Scope': await scopeOf(owner), 'If-Match': '"2"', 'Content-Type': 'application/json' } });
  assert.equal(restored.status, 200);
  assert.equal((await look(file)).status, 404);
  assert.equal(await draw(file, { version: 3 }), 201);
});
