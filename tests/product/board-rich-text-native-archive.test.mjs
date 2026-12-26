import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const label = (id, type, text, x = 0) => ({ id, type, text, x, y: 0, w: 188, h: 160 });
const format = (basis, fields) => ({ version: 1, label: { basis, ...fields } });
const byId = entries => [...entries].sort((a, b) => a.objectId.localeCompare(b.objectId));
const archiveFile = (name, scene, importId) => ({ format: 'canevif-board', version: 2, name, scene, ...(importId && { importId }) });

test('native label archive reorders canonical receipts and binds valid rich text only to imported objects', { timeout: 25_000 }, async t => {
  const database = await temporaryDatabase();
  const sockets = [];
  let app;
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally {
      try { await app?.close(); }
      finally { await database.close(); }
    }
  });
  app = await startServer(database.path, { staticDir: null, secureCookies: false });
  const [owner, reader] = await Promise.all([
    account(app.url, 'Anne Archive enrichie'), account(app.url, 'Camille Lecture archive'),
  ]);

  async function call(path, { actor = owner, method = 'GET', body, status = 200,
    pin = actor.id, version, code } = {}) {
    const response = await fetch(app.url + path, { method, signal: AbortSignal.timeout(7_500),
      headers: { Cookie: actor.cookie, Origin: app.url, ...(pin !== null && { 'X-Canevif-Account': pin }),
        ...(version !== undefined && { 'X-Canevif-Native-Archive-Version': version }), ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }) });
    const data = await response.json();
    assert.equal(response.status, status, `${method} ${path}: ${data.code ?? ''}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (code) assert.equal(data.code, code);
    return data;
  }

  async function open(id, actor = owner) {
    const live = connectBoard(app.url, id, actor.cookie, [['account', actor.id], ['richText', '1'], ['richTextLists', '1']]);
    sockets.push(live);
    await live.open;
    return { live, snapshot: await live.next(event => event.type === 'snapshot') };
  }

  const { organization } = await call('/api/organizations', { method: 'POST', status: 201, body: { name: 'Archives de recette' } });
  const orgPath = `/api/organizations/${organization.id}`;
  const { space } = await call(`${orgPath}/spaces`, { method: 'POST', status: 201, body: { name: 'Équipe de recette' } });
  const { token } = await call(`${orgPath}/invites`, { method: 'POST', status: 201 });
  await call('/api/organization-invites/redeem', { actor: reader, method: 'POST', body: { token } });
  const openLabel = { id: 'open', name: 'Diffusion libre', description: '', color: 'blue', guidelineUrl: null };
  const teamLabel = { id: 'team', name: 'Diffusion interne', description: '', color: 'teal', guidelineUrl: null };
  async function publishPolicy(expectedVersion, restrictReplication) {
    const path = `${orgPath}/classification`;
    const { state } = await call(path, { method: 'PUT', body: {
      expectedVersion, catalog: { labels: [openLabel, { ...teamLabel, restrictReplication }], defaultId: teamLabel.id },
    } });
    return (await call(`${path}/publish`, { method: 'POST', body: { expectedVersion: state.version } })).state;
  }
  const policy = await publishPolicy(0, false);
  const { board: source } = await call('/api/boards', { method: 'POST', status: 201, body: { name: 'Source de recette', spaceId: space.id } });
  await call(`${boardPath(source.id)}/share`, { method: 'POST', body: { email: reader.email, role: 'viewer' } });
  const { live, snapshot } = await open(source.id);
  async function commit(type, data) {
    const op = { id: randomUUID(), ...data };
    live.send({ type, draftScope: snapshot.draftScope, op });
    return live.next(message => message.type === 'op' && message.op.id === op.id);
  }

  const note = label('post-it-enrichi', 'sticky', 'C’est quand même pas mal\nDétail');
  const text = label('texte-enrichi', 'text', 'Équipe e\u0301👩‍💻 demain', 250);
  const control = label('rectangle-simple', 'rect', 'Objet non éligible', 500);
  const noteFormat = format(note.text, { runs: [{ start: 12, end: 16, family: 'serif', underline: true }], list: [
    { start: 0, kind: 'ordered', depth: 1 },
    { start: note.text.indexOf('\n') + 1, kind: 'ordered', depth: 1, continuation: true },
  ] });
  const textFormat = format(text.text, { runs: [{ start: 7, end: 14, family: 'mono', strikethrough: true }] });
  const objects = [note, text, control];
  const formats = [{ objectId: note.id, format: noteFormat }, { objectId: text.id, format: textFormat }];
  const creations = [];
  for (const object of objects) creations.push(await commit('op', { kind: 'create', object }));
  let revision;
  for (const [index, entry] of formats.entries()) {
    const result = await commit('op-rich-text', { kind: 'update', objectId: entry.objectId, observedRevision: creations[index].revision,
      expectedText: objects[index].text, expectedTextFormat: null, patch: {}, textFormat: entry.format });
    assert.deepEqual(result.textFormat, entry.format);
    revision = result.revision;
  }

  const path = `${boardPath(source.id)}/native-archive`;
  const query = { version: '2' };
  const plain = await call(path, { actor: reader });
  assert.deepEqual(plain, { revision, objects });
  assert.deepEqual(await call(path, { actor: reader, version: '1', pin: null }), plain);
  const rich = await call(path, { actor: reader, ...query });
  assert.equal(rich.archiveVersion, 2);
  assert.equal(rich.revision, revision);
  assert.deepEqual(rich.objects, objects);
  assert.deepEqual(byId(rich.textFormats), formats);
  for (const field of ['organizationId', 'classification', 'members', 'draftScope']) assert.equal(Object.hasOwn(rich, field), false);
  for (const pin of [null, owner.id, `${reader.id}, ${reader.id}`]) {
    await call(path, { actor: reader, ...query, pin, status: 403, code: 'native_archive_account_changed' });
  }
  await call(path, { actor: reader, version: '2, 2', status: 400 });
  assert.deepEqual(await call(path, query), rich);
  await publishPolicy(policy.version, true);
  const blocked = await call(path, { actor: reader, ...query, status: 403, code: 'board_replication_restricted' });
  assert.deepEqual(Object.keys(blocked).sort(), ['code', 'message']);
  assert.deepEqual(await call(path, query), rich);

  const submit = (body, options) => call('/api/boards/import', { method: 'POST', status: 201, body, ...options });
  const libraryIds = async () => (await call('/api/boards')).boards.map(board => board.id).sort();
  const before = await libraryIds();
  const importId = randomUUID();
  const input = archiveFile('Copie enrichie de recette', { objects, textFormats: formats, description: 'Un aller-retour canonique.' }, importId);
  const malformedLabel = style => ({ objectId: note.id, format: format(note.text, style) });
  for (const invalid of [
    [formats[0], formats[0]],
    [{ ...formats[0], objectId: 'identifiant-absent' }],
    [{ objectId: control.id, format: format(control.text, { defaults: { underline: true } }) }],
    [{ ...formats[0], format: format('Texte périmé', { defaults: { underline: true } }) }],
    [malformedLabel({ runs: [{ start: 0, end: 1, link: 'https://user@example.test/guide' }] })],
    [malformedLabel({ list: [{ start: 0, kind: 'bullet', depth: 2 }] })],
  ]) await submit({ ...input, scene: { ...input.scene, textFormats: invalid } }, { status: 400 });
  await submit({ ...input, objects }, { status: 400 });
  await submit({ ...input, version: 9 }, { status: 400 });
  await submit(input, { pin: reader.id, status: 403, code: 'board_import_account_changed' });
  await submit(archiveFile(input.name, input.scene), { pin: null, status: 403, code: 'board_import_account_changed' });

  const wide = label('trop-de-format', 'text', '界'.repeat(8192));
  const wideFormat = format(wide.text, { runs: Array.from({ length: 128 }, (_, i) => ({
    start: i * 2, end: i * 2 + 1, family: 'mono', bold: true, italic: true, underline: true, strikethrough: true, color: '#334455',
  })) });
  assert.ok(Buffer.byteLength(JSON.stringify(wideFormat)) > 32 * 1024);
  await submit(archiveFile('Format hors borne', { objects: [wide], textFormats: [{ objectId: wide.id, format: wideFormat }] }, importId), { status: 400 });
  const tooMany = Array.from({ length: 10_001 }, (_, index) => label(`repere-${index}`, 'sticky', '', index));
  await submit(archiveFile('Scène hors borne', { objects: tooMany, textFormats: [] }, importId), { status: 400 });
  assert.deepEqual(await libraryIds(), before);

  const imported = await submit(input);
  const { board: copy } = imported;
  assert.notEqual(copy.id, source.id);
  assert.equal(copy.role, 'owner');
  assert.equal(copy.organizationId, undefined);
  assert.equal(copy.description, input.scene.description);
  const { snapshot: copied } = await open(copy.id);
  assert.equal(copied.revision, 0);
  assert.deepEqual(copied.objects, objects);
  assert.deepEqual(byId(copied.textFormats), formats);
  const sql = new DatabaseSync(database.path, { readOnly: true });
  try {
    const rows = sql.prepare(`SELECT r.object_id, r.created_revision, o.created_revision AS object_revision, o.payload
      FROM board_rich_text r JOIN board_objects o ON r.board_id = o.board_id AND r.object_id = o.id
      WHERE r.board_id = ? ORDER BY r.object_id`).all(copy.id);
    assert.deepEqual(rows.map(row => [row.object_id, row.created_revision]), [[note.id, -3], [text.id, -2]]);
    for (const row of rows) {
      assert.equal(row.created_revision, row.object_revision);
      assert.equal(Object.hasOwn(JSON.parse(row.payload), 'textFormat'), false);
    }
  } finally { sql.close(); }
  assert.deepEqual(await submit({ ...input, scene: { ...input.scene, textFormats: [...formats].reverse() } }), imported);
  await submit({ ...input, scene: { ...input.scene, textFormats: [formats[0], {
    objectId: text.id, format: format(text.text, { defaults: { family: 'sans' } }),
  }] } }, { status: 409, code: 'board_import_request_changed' });
  await call(`${boardPath(copy.id)}/native-archive`, { actor: reader, ...query, status: 404 });

  const { board: originalFormat } = await submit({ name: 'Tableau ancien', objects, importId: randomUUID() });
  const oldPath = `${boardPath(originalFormat.id)}/native-archive`;
  assert.deepEqual(await call(oldPath), { revision: 0, objects });
  assert.deepEqual(await call(oldPath, query), { revision: 0, objects, archiveVersion: 2, textFormats: [] });
  assert.deepEqual(await libraryIds(), [...before, copy.id, originalFormat.id].sort());
});
