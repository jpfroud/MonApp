import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

test('shared table view belongs to the confirmed original grid and its current authorized members', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  let app = await start();
  let live;
  t.after(async () => {
    try { await live?.close(); await app?.close(); }
    finally { await database.close(); }
  });
  const [owner, editor, viewer, outsider] = await Promise.all(['Lou', 'Ari', 'Noa', 'Sam'].map(name => account(app.url, name)));
  async function call(actor, path, { method = 'GET', body, status = 200, code, pin = actor.id } = {}) {
    const response = await fetch(app.url + path, { method, signal: AbortSignal.timeout(5000), headers: {
      Cookie: actor.cookie, Origin: app.url, ...(pin && { 'X-Canevif-Account': pin }),
      ...(body && { 'Content-Type': 'application/json' }),
    }, ...(body && { body: JSON.stringify(body) }) });
    const data = await response.json();
    assert.equal(response.status, status, data.code);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (code) assert.equal(data.code, code);
    return data;
  }
  const fields = ['text', 'date'].map(kind => ({ id: randomUUID(), kind }));
  const text = serializeTableText([['Projet', 'Période'], ['Nom de cellule privé', '2026-03-19']]);
  const object = { id: 'grille-partagee', type: 'table', x: 30, y: 30, w: 360, h: 220, text };
  const { board } = await call(owner, '/api/boards/import', { method: 'POST', status: 201, body: {
    name: 'Tableau de vues partagé', objects: [object], tableFields: [{ objectId: object.id, fields }],
  } });
  const path = '/api/boards/' + board.id;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    await call(owner, path + '/share', { method: 'POST', body: { email: member.email, role } });
  }
  const { generation } = await call(owner, path + '/table-fields/' + object.id);
  const viewPath = (value = generation, id = object.id) => path + '/table-shared-view/' + id + '?generation=' + value;
  const { draftScope, revision } = await call(owner, path);
  assert.ok(draftScope);
  const [title, date] = fields.map(field => field.id);
  const view = { version: 1, name: '<Vue de livraison>', basis: 'fields', settings: {
    query: '', filterColumn: null, filterMode: 'all', rules: [], order: [title, date], hidden: [],
    sortColumn: date, sortDirection: 'asc', groupColumn: null,
    presentation: { mode: 'timeline', title, start: date, end: null, scale: 'month', anchor: '2026-03-01' },
  } };
  const write = (target, options = {}) => ({ method: 'PUT', body: { draftScope, expectedTag: null, view: target, ...options } });
  const empty = { generation, tag: null, view: null, unavailable: false };
  assert.deepEqual(await call(viewer, viewPath()), empty);
  await call(viewer, viewPath(), { pin: null, status: 403, code: 'shared_table_view_account_changed' });
  await call(viewer, viewPath(), { pin: owner.id, status: 403, code: 'shared_table_view_account_changed' });
  await call(editor, viewPath(), { ...write(view), status: 403, code: 'forbidden' });
  await call(outsider, viewPath(), { status: 404, code: 'board_not_found' });
  await call(owner, viewPath(generation + 1), { ...write(view), status: 409, code: 'shared_table_view_generation' });
  await call(owner, viewPath(generation, 'autre-grille'), { status: 404, code: 'table_not_found' });
  await call(owner, viewPath(), { ...write(view, { draftScope: 'ancienne-portee' }), status: 403, code: 'write_scope_changed' });
  await call(owner, viewPath(), { ...write({ ...view, settings: { ...view.settings, query: 'recherche privée' } }), status: 400, code: 'invalid_request' });
  await call(owner, viewPath(), { ...write({ ...view, settings: { ...view.settings, sortColumn: randomUUID() } }), status: 409, code: 'shared_table_view_columns' });

  const published = await call(owner, viewPath(), write({ ...view, privateDraftValue: 'champ hors contrat' }));
  assert.ok(published.tag);
  assert.deepEqual(published.view, view);
  assert.equal((await call(owner, path)).revision, revision);
  assert.deepEqual(await call(viewer, viewPath()), published);
  assert(!JSON.stringify(await call(owner, path + '/native-archive')).includes(view.name));
  const { board: copy } = await call(owner, path + '/duplicate', { method: 'POST', status: 201, body: { name: 'Copie indépendante' } });
  const copyPath = '/api/boards/' + copy.id;
  const { generation: copyGeneration } = await call(owner, copyPath + '/table-fields/' + object.id);
  assert.deepEqual(await call(owner, copyPath + '/table-shared-view/' + object.id + '?generation=' + copyGeneration),
    { ...empty, generation: copyGeneration });

  await app.close();
  app = await start();
  assert.deepEqual(await call(editor, viewPath()), published);
  await call(owner, viewPath(), { ...write(view), status: 409, code: 'shared_table_view_changed' });
  const withdrawn = await call(owner, viewPath(), write(null, { expectedTag: published.tag }));
  assert.notEqual(withdrawn.tag, published.tag);
  assert.deepEqual(withdrawn, { ...empty, tag: withdrawn.tag });
  await call(owner, viewPath(), { ...write(view), status: 409, code: 'shared_table_view_changed' });
  const replaced = await call(owner, viewPath(), write(view, { expectedTag: withdrawn.tag }));
  assert.deepEqual(await call(viewer, viewPath()), replaced);

  live = connectBoard(app.url, board.id, owner.cookie);
  await live.open;
  const liveScene = await live.next(event => event.type === 'snapshot');
  const submit = async operation => {
    const op = { id: randomUUID(), ...operation };
    live.send({ type: 'op', op, draftScope: liveScene.draftScope });
    return live.next(event => event.type === 'op' && event.op.id === op.id);
  };
  await submit({ kind: 'delete', objectId: object.id });
  await call(viewer, viewPath(), { status: 404, code: 'table_not_found' });
  const recreated = await submit({ kind: 'create', object });
  await call(viewer, viewPath(), { status: 409, code: 'shared_table_view_generation' });
  // La même grille remise retrouve sa vue ; une autre sous le même identifiant n’en hérite pas.
  assert.deepEqual(await call(viewer, viewPath(recreated.revision)), { ...replaced, generation: recreated.revision });
  await submit({ kind: 'delete', objectId: object.id });
  const other = await submit({ kind: 'create', object: { ...object, text: serializeTableText([['Autre', 'Grille'], ['', '']]) } });
  assert.deepEqual(await call(viewer, viewPath(other.revision)), { ...empty, generation: other.revision });
});
