import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { visitorAnimals, visitorName, visitorThemes } from '../../server/visitor-identity.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const original = { version: 0, avatars: 'animals', linkContent: true, editorsInvite: true, animatorsShown: false };

test('the owner changes the shared settings, and only pages that know them hear about it', async t => {
  const db = await temporaryDatabase();
  let app = await startServer(db.path, { staticDir: null });
  const connections = [];
  const stop = async () => {
    await Promise.all(connections.splice(0).map(connection => connection.close()));
    await app.close();
  };
  t.after(async () => { try { await stop(); } finally { await db.close(); } });
  const [owner, editor, stranger, reader, guide] = await Promise.all(['Lou', 'Jo', 'Léa', 'Noa', 'Sam'].map(name => account(app.url, name)));
  const object = { id: randomUUID(), type: 'sticky', text: 'À garder', x: 0, y: 0, w: 200, h: 140 };
  const { data: { board: { id } } } = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Réglages', objects: [object] } });
  const call = (actor, path, method, body, pin = actor.id) => request(app.url, `/api/boards/${id}${path}`, { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': pin } });
  assert.equal((await call(owner, '/share', 'POST', { email: editor.email, role: 'editor' })).status, 200);
  const open = async (actor, capable = true) => {
    const connection = connectBoard(app.url, id, actor.cookie, [['account', actor.id], ...(capable ? [['boardSettings', '1']] : [])]);
    connections.push(connection);
    await connection.open;
    return { connection, snapshot: await connection.next(item => item.type === 'snapshot') };
  };
  const [lead, colleague, older] = [await open(owner), await open(editor), await open(owner, false)];
  assert.deepEqual(lead.snapshot.boardSettings, original);
  assert.equal(Object.hasOwn(older.snapshot, 'boardSettings'), false);
  const unexpected = [];
  older.connection.socket.on('message', raw => { if (JSON.parse(String(raw)).type === 'board-settings') unexpected.push(raw); });

  const { draftScope } = lead.snapshot;
  const save = (actor, body, pin) => call(actor, '/appearance/settings', 'PATCH', { draftScope, expectedVersion: 0, ...body }, pin);
  assert.equal((await save(editor, { avatars: 'music', draftScope: colleague.snapshot.draftScope })).status, 403);
  // Lire, ou animer sans posséder, ne suffit pas.
  for (const [actor, role] of [[reader, 'viewer'], [guide, 'editor']]) assert.equal((await call(owner, '/share', 'POST', { email: actor.email, role })).status, 200);
  assert.equal((await call(owner, `/facilitators/${guide.id}`, 'PUT', { facilitator: true })).status, 200);
  for (const actor of [reader, guide]) {
    // Un lecteur ne reçoit pas de portée d’écriture : celle du propriétaire ne lui sert pas davantage.
    const scope = (await open(actor)).snapshot.draftScope ?? draftScope;
    assert.equal((await save(actor, { avatars: 'music', draftScope: scope })).status, 403, actor.name);
  }
  assert.equal((await save(owner, { avatars: 'music', draftScope: randomUUID() })).status, 403);
  assert.equal((await request(app.url, `/api/boards/${id}/appearance/settings`, { cookie: owner.cookie, method: 'PATCH', body: { draftScope, expectedVersion: 0, avatars: 'music' },
    headers: { 'X-Canevif-Account': owner.id, Origin: 'https://ailleurs.example.test' } })).status, 403);
  assert.equal((await save(stranger, { avatars: 'music' })).status, 404);
  assert.equal((await save(owner, { avatars: 'music' }, editor.id)).status, 403);
  for (const wrong of [{}, { avatars: 'robots' }, { avatars: '__proto__' }, { linkContent: 'non' }, { avatars: 'music', other: 1 }, { avatars: 'music', expectedVersion: -1 }]) {
    assert.equal((await save(owner, wrong)).status, 400, JSON.stringify(wrong));
  }
  const saved = { version: 1, avatars: 'music', linkContent: true, editorsInvite: true, animatorsShown: false };
  assert.deepEqual((await save(owner, { avatars: 'music' })).data.settings, saved);
  assert.deepEqual(await colleague.connection.next(item => item.type === 'board-settings'), { type: 'board-settings', settings: saved });
  assert.equal((await save(owner, { linkContent: false })).data.code, 'board_settings_changed');
  assert.deepEqual((await save(owner, { avatars: 'music', expectedVersion: 1 })).data.settings, saved, 'le même choix ne compte pas comme un changement');
  const final = { version: 2, avatars: 'music', linkContent: false, editorsInvite: true, animatorsShown: false };
  assert.deepEqual((await save(owner, { linkContent: false, expectedVersion: 1 })).data.settings, final);

  // La ligne masquée ne se lit pas comme un objet, et survit à un redémarrage.
  const objects = async () => (await call(owner, '', 'GET')).data.objects.map(entry => entry.id);
  assert.deepEqual(await objects(), [object.id]);
  await colleague.connection.next(item => item.type === 'board-settings' && item.settings.version === 2);
  assert.deepEqual(unexpected, []);
  await stop();
  app = await startServer(db.path, { staticDir: null });
  const reopened = await open(owner);
  assert.deepEqual(reopened.snapshot.boardSettings, final);
  assert.deepEqual(await objects(), [object.id]);

  // Aucun objet ne peut prendre l’identifiant de la ligne masquée.
  const forged = { id: randomUUID(), kind: 'create', object: { ...object, id: ':settings' } };
  reopened.connection.socket.send(JSON.stringify({ type: 'op', draftScope: reopened.snapshot.draftScope, op: forged }));
  assert.notEqual((await reopened.connection.next(item => item.type !== 'board-settings' && (item.opId === forged.id || item.code))).type, 'op');
  assert.deepEqual((await open(owner)).snapshot.boardSettings, final);

  // Un duplicata garde les réglages sans montrer la ligne ; un tableau archivé ne se règle plus.
  const copied = await call(owner, '/duplicate', 'POST', {});
  assert.equal(copied.status, 201);
  const copy = connectBoard(app.url, copied.data.board.id, owner.cookie, [['account', owner.id], ['boardSettings', '1']]);
  connections.push(copy);
  const duplicate = await copy.next(item => item.type === 'snapshot');
  assert.deepEqual(duplicate.boardSettings, { ...final, version: 1 });
  assert.equal(duplicate.objects.length, 1);
  assert.equal((await call(owner, '/archive', 'POST')).status, 200);
  assert.equal((await save(owner, { avatars: 'travel', expectedVersion: 2, draftScope: reopened.snapshot.draftScope })).status, 404);
});

test('every avatar theme names each animal once', () => {
  for (const [theme, names] of Object.entries(visitorThemes)) {
    assert.equal(names.length, Object.keys(visitorAnimals).length, theme);
    assert.equal(new Set(names).size, names.length, theme);
  }
  assert.equal(visitorName({ name: '', animal: 'bird' }, 'music'), 'Guitare de passage');
  assert.equal(visitorName({ name: 'Ana', animal: 'bird' }, 'travel'), 'Ana');
  assert.equal(visitorName({ name: '', animal: 'turtle' }), 'Tortue de passage');
});
