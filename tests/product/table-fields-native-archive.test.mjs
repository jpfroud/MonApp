import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => '/api/boards/' + id;
const openLabel = { id: 'open', name: 'Diffusion libre', description: '', color: 'blue', guidelineUrl: null };
const teamLabel = { id: 'team', name: 'Diffusion interne', description: '', color: 'teal', guidelineUrl: null };

test('native JSON preserves active table layouts, uses replication rights, and imports canonically', { timeout: 25_000 }, async t => {
  const database = await temporaryDatabase();
  let app, live;
  t.after(async () => {
    try { await live?.close(); }
    finally {
      try { await app?.close(); }
      finally { await database.close(); }
    }
  });
  app = await startServer(database.path, { staticDir: null, secureCookies: false });
  const [owner, reader] = await Promise.all([
    account(app.url, 'Propriétaire de l’archive'), account(app.url, 'Lecteur de l’archive'),
  ]);
  async function call(path, { actor = owner, pin = actor.id, method = 'GET', body, status = 200, code } = {}) {
    const response = await fetch(app.url + path, {
      method, signal: AbortSignal.timeout(5_000),
      headers: { Cookie: actor.cookie, Origin: app.url, 'X-Canevif-Account': pin,
        ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    assert.equal(response.status, status, method + ' ' + path + ': ' + (data.code ?? ''));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (code) assert.equal(data.code, code);
    return data;
  }
  const { organization } = await call('/api/organizations', { method: 'POST', status: 201, body: { name: 'Archives d’équipe' } });
  const orgPath = '/api/organizations/' + organization.id;
  const { space } = await call(orgPath + '/spaces', { method: 'POST', status: 201, body: { name: 'Espace de recette' } });
  const { token } = await call(orgPath + '/invites', { method: 'POST', status: 201 });
  await call('/api/organization-invites/redeem', { actor: reader, method: 'POST', body: { token } });
  const catalogPath = orgPath + '/classification';
  async function publishReplication(label, expectedVersion) {
    const { state } = await call(catalogPath, { method: 'PUT',
      body: { expectedVersion, catalog: { labels: [openLabel, label], defaultId: label.id } } });
    return (await call(catalogPath + '/publish', { method: 'POST', body: { expectedVersion: state.version } })).state;
  }
  const initialPolicy = await publishReplication(teamLabel, 0);
  const { board: source } = await call('/api/boards', {
    method: 'POST', status: 201, body: { name: 'Grilles portables', spaceId: space.id },
  });
  const sourcePath = boardPath(source.id);
  await call(sourcePath + '/share', { method: 'POST', body: { email: reader.email, role: 'viewer' } });

  live = connectBoard(app.url, source.id, owner.cookie);
  await live.open;
  const { draftScope } = await live.next(event => event.type === 'snapshot');
  async function submit(operation) {
    const op = { id: randomUUID(), ...operation };
    live.send({ type: 'op', op, draftScope });
    return live.next(event => event.type === 'op' && event.op.id === op.id);
  }
  const text = serializeTableText([['Projet', 'Montant', 'Échéance'], ['Équipe îlot', '1,25', '2024-02-29']]);
  const table = (id, x) => ({ id, type: 'table', x, y: 20, w: 400, h: 200, text });
  const first = table('grille-b', 10);
  const second = table('grille-a', 450);
  const dormant = table('grille-dormante', 890);
  const note = { id: 'note-sans-champs', type: 'sticky', x: 10, y: 250, w: 120, h: 90, text: 'Un repère' };
  async function createTyped(object) {
    const { revision: generation } = await submit({ kind: 'create', object });
    assert.ok(generation > 0);
    const fields = ['text', 'decimal', 'date'].map(kind => ({ id: randomUUID(), kind }));
    const updated = await submit({ kind: 'update', objectId: object.id, patch: { text, tableFields: fields },
      expectedText: text, expectedTableFields: { generation, fields: null } });
    assert.deepEqual(updated.tableFields, { generation, fields });
    return { objectId: object.id, fields };
  }
  const firstLayout = await createTyped(first);
  const secondLayout = await createTyped(second);
  await createTyped(dormant);
  const { revision } = await submit({ kind: 'create', object: note });
  const { generation } = await call(sourcePath + '/table-fields/' + first.id);
  const sharedView = sourcePath + '/table-shared-view/' + first.id + '?generation=' + generation;
  const view = { version: 1, name: 'Vue partagée ponctuelle', basis: 'fields', settings: {
    query: '', filterColumn: null, sortColumn: null, sortDirection: 'asc', groupColumn: null, filterMode: 'all',
    order: firstLayout.fields.map(field => field.id), hidden: [], rules: [],
  } };
  await call(sharedView, { method: 'PUT', body: { draftScope, expectedTag: null, view } });
  assert.deepEqual((await call(sharedView, { actor: reader })).view, view);
  const sql = new DatabaseSync(database.path);
  try {
    // An old runtime can leave the sidecar present with a stale text digest.
    assert.equal(sql.prepare('UPDATE board_table_fields SET text_digest = ? WHERE board_id = ? AND object_id = ?')
      .run('0'.repeat(64), source.id, dormant.id).changes, 1);
  } finally { sql.close(); }

  const nativePath = sourcePath + '/native-archive';
  await call(nativePath, { actor: reader, pin: owner.id, status: 403, code: 'native_archive_account_changed' });
  const archive = await call(nativePath, { actor: reader });
  assert.deepEqual(archive, { revision, objects: [first, second, dormant, note], tableFields: [secondLayout, firstLayout] });
  assert.deepEqual(await call(nativePath), archive);
  await publishReplication({ ...teamLabel, restrictReplication: true }, initialPolicy.version);
  const sharedBlocked = await call(sharedView, { actor: reader, status: 403, code: 'board_replication_restricted' });
  assert.deepEqual(Object.keys(sharedBlocked).sort(), ['code', 'message']);
  assert.deepEqual((await call(sharedView)).view, view);
  const blocked = await call(nativePath, { actor: reader, status: 403, code: 'board_replication_restricted' });
  assert.deepEqual(Object.keys(blocked).sort(), ['code', 'message']);
  assert.deepEqual(await call(nativePath), archive);
  assert.deepEqual((await call(sourcePath + '/table-fields/' + first.id, { actor: reader })).fields, firstLayout.fields);

  const send = (body, options) => call('/api/boards/import', { method: 'POST', status: 201, body, ...options });
  const libraryIds = async () => (await call('/api/boards')).boards.map(board => board.id).sort();
  const input = { ...archive, name: 'Grilles réimportées', importId: randomUUID() };
  const previousIds = await libraryIds();
  const replaceMiddleField = changes => ({ ...firstLayout,
    fields: [firstLayout.fields[0], { ...firstLayout.fields[1], ...changes }, firstLayout.fields[2]] });
  for (const invalid of [
    null,
    [firstLayout, firstLayout],
    [{ ...firstLayout, objectId: 'grille-inconnue' }],
    [{ ...firstLayout, objectId: note.id }],
    [{ ...firstLayout, fields: firstLayout.fields.slice(0, 2) }],
    [replaceMiddleField({ id: 'champ-non-uuid' })],
    [replaceMiddleField({ id: firstLayout.fields[0].id })],
    [replaceMiddleField({ kind: 'number' })],
    [replaceMiddleField({ kind: 'date' })],
  ]) {
    await send({ ...input, tableFields: invalid }, { status: 400, code: 'invalid_request' });
  }
  assert.deepEqual(await libraryIds(), previousIds);

  const imported = await send(input);
  const { board: copy } = imported;
  assert.notEqual(copy.id, source.id);
  assert.equal(copy.role, 'owner');
  assert.equal(copy.organizationId, undefined);
  const copyPath = boardPath(copy.id);
  assert.deepEqual(await call(copyPath + '/native-archive'), { ...archive, revision: 0 });
  assert.deepEqual(await call(copyPath + '/table-fields/' + first.id), { generation: -4, fields: firstLayout.fields });
  assert.deepEqual(await call(copyPath + '/table-fields/' + dormant.id), { generation: -2, fields: null });
  await call(copyPath + '/native-archive', { actor: reader, status: 404, code: 'board_not_found' });
  assert.deepEqual(await send({ ...input, tableFields: [...input.tableFields].reverse() }), imported);
  await send({ ...input, tableFields: [secondLayout, replaceMiddleField({ kind: 'text' })] },
    { status: 409, code: 'board_import_request_changed' });

  const legacy = { name: 'Archive de grille sans champs', objects: [first], importId: randomUUID() };
  const legacyImport = await send(legacy);
  assert.deepEqual(await send({ ...legacy, tableFields: [] }), legacyImport);
  const legacyPath = boardPath(legacyImport.board.id);
  assert.deepEqual(await call(legacyPath + '/native-archive'), { revision: 0, objects: legacy.objects });
  assert.deepEqual(await call(legacyPath + '/table-fields/' + first.id), { generation: -1, fields: null });
  assert.deepEqual(await libraryIds(), [...previousIds, copy.id, legacyImport.board.id].sort());
});
