import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: false, authRateLimit: false });
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); } finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, viewer] = await Promise.all(['Lou', 'Sami'].map(name => account(app.url, name)));
  const call = async (path, status, method = 'GET', body) => {
    const answer = await request(app.url, path, { cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id }, method, body });
    assert.equal(answer.status, status, JSON.stringify(answer.data));
    return answer.data;
  };
  const item = (id, type, x, more) => ({ id, type, text: id, x, y: 0, w: 140, h: 100, ...more });
  const { board } = await call('/api/boards/import', 201, 'POST', { name: 'Harmonies', objects: [
    item('titre', 'text', 0), item('sous-titre', 'text', 200), item('forme', 'rect', 400, { fill: '#ffffff' }), item('note', 'sticky', 600, { fill: '#fff1a5' }),
    item('zone', 'frame', 0, { y: 300, fill: '#ffffff' }), item('lien', 'line', 0, { y: 600, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }),
    item('verrou', 'text', 800, { locked: true }), item('groupe', 'text', 1000, { groupId: 'ensemble' }), item('ovale', 'ellipse', 1200, { fill: '#ffffff', groupId: 'ensemble' }),
  ] });
  const path = `/api/boards/${board.id}`;
  await call(`${path}/share`, 200, 'POST', { email: viewer.email, role: 'viewer' });
  async function connect(actor, query = [['textBackgrounds', '1'], ['colorBatches', '1']]) {
    const client = connectBoard(app.url, board.id, actor.cookie, [['account', actor.id], ...query]);
    sockets.push(client);
    await client.open;
    return { client, snapshot: await client.next(message => message.type === 'snapshot') };
  }
  const scene = async () => { const { revision, objects } = await call(path, 200); return { revision, objects }; };
  const backgrounds = async () => Object.fromEntries((await connect(owner)).snapshot.textBackgrounds.map(({ objectId, color }) => [objectId, color]));
  return { owner, viewer, connect, scene, backgrounds, call, path, ids: Object.fromEntries((await scene()).objects.map(({ id, text }) => [text, id])) };
}

const painted = (objectId, observedRevision, expectedColor, color) => ({ id: randomUUID(), kind: 'update', objectId, patch: {},
  expectedTextBackground: { observedRevision, expectedColor, color } });
const filled = (objectId, fill) => ({ id: randomUUID(), kind: 'update', objectId, patch: { fill } });

/** Chaque élément d’un message `ops` arrive seul : la réponse est la liste complète, ou le refus du lot. */
const receives = ({ client }, operations) => Promise.all(operations.map(({ id }) => client.fresh(event => event.type === 'op' && event.op.id === id)));

async function send(connection, operations, more = {}) {
  const { client, snapshot } = connection;
  const message = { type: 'op-batch-colors', id: randomUUID(), draftScope: snapshot.draftScope, operations, ...more };
  const answer = Promise.race([receives(connection, operations), client.fresh(event => event.type === 'batch-error' && event.id === message.id)]);
  client.send(message);
  return { message, answer: await answer };
}

test('text backgrounds and fills change in one message, reach every reader and come back the same way', async t => {
  const f = await fixture(t);
  const { ids } = f;
  const [author, reader, legacy] = await Promise.all([f.connect(f.owner), f.connect(f.viewer), f.connect(f.viewer, [])]);
  assert.equal(author.snapshot.colorBatches, true);
  assert.equal(legacy.snapshot.colorBatches, undefined);
  const before = await f.scene();
  const operations = [painted(ids.titre, before.revision, null, '#bde9e1'), painted(ids['sous-titre'], before.revision, null, '#ddc5ff'),
    filled(ids.forme, '#bde9e1'), filled(ids.note, '#ddc5ff'), filled(ids.zone, '#bde9e1')];
  const seen = [reader, legacy].map(connection => receives(connection, operations));
  const { message, answer } = await send(author, operations);
  const [received, old] = await Promise.all(seen);
  assert.deepEqual(answer, received);
  assert.deepEqual(received.map(({ op, textBackground }) => textBackground ?? op.patch.fill), ['#bde9e1', '#ddc5ff', '#bde9e1', '#ddc5ff', '#bde9e1']);
  assert.ok(old.every(entry => !Object.hasOwn(entry, 'textBackground')) && old.length === 5);
  assert.equal(JSON.stringify(old).includes('expectedTextBackground'), false);
  assert.deepEqual(await f.backgrounds(), { [ids.titre]: '#bde9e1', [ids['sous-titre']]: '#ddc5ff' });
  const after = await f.scene();
  assert.equal(after.revision, before.revision + 5);

  // Un envoi repris rend son reçu sans rien réécrire ; le même numéro avec un autre contenu est refusé.
  assert.equal((await author.client.answer(message, event => event.type === 'ack' && event.opId === operations[4].id)).revision, after.revision);
  const altered = [{ ...operations[0], expectedTextBackground: { ...operations[0].expectedTextBackground, color: '#ffffff' } }, ...operations.slice(1)];
  assert.equal((await author.client.answer({ ...message, operations: altered }, event => event.type === 'batch-error')).code, 'operation_id_conflict');
  assert.equal((await f.scene()).revision, after.revision);

  const back = await send(author, [painted(ids.titre, before.revision, '#bde9e1', null), painted(ids['sous-titre'], before.revision, '#ddc5ff', null),
    filled(ids.forme, '#ffffff'), filled(ids.note, '#fff1a5'), filled(ids.zone, '#ffffff')]);
  assert.equal(back.answer.length, 5);
  assert.deepEqual(await f.backgrounds(), {});
  assert.deepEqual((await f.scene()).objects, before.objects);
});

test('one refused text leaves the whole selection as it was', async t => {
  const f = await fixture(t);
  const { ids } = f;
  const [author, reader, legacy] = await Promise.all([f.connect(f.owner), f.connect(f.viewer), f.connect(f.owner, [['textBackgrounds', '1']])]);
  const before = await f.scene();
  const good = () => [filled(ids.forme, '#bde9e1'), painted(ids.titre, before.revision, null, '#bde9e1')];
  const refused = async (connection, operations, code, more) => {
    assert.equal((await send(connection, operations, more)).answer.code, code);
    assert.deepEqual(await f.scene(), before);
    assert.deepEqual(await f.backgrounds(), {});
  };
  await refused(author, [...good(), painted(ids.verrou, before.revision, null, '#bde9e1')], 'object_locked');
  await refused(author, [...good(), painted(ids.groupe, before.revision, null, '#bde9e1')], 'invalid_request');
  await refused(author, [...good(), painted(ids.note, before.revision, null, '#bde9e1')], 'invalid_request');
  await refused(author, [...good(), painted(ids['sous-titre'], before.revision, '#ffffff', '#bde9e1')], 'text_background_changed');
  await refused(author, [...good(), painted(ids['sous-titre'], before.revision + 1, null, '#bde9e1')], 'object_replaced');
  await refused(author, [...good(), painted(ids.titre, before.revision, null, '#ddc5ff')], 'invalid_request');
  await refused(author, [...good(), filled(ids.lien, '#bde9e1')], 'invalid_request');
  await refused(author, [filled(ids.forme, '#bde9e1')], 'invalid_request');
  await refused(author, [...good(), { ...filled(ids.note, '#bde9e1'), patch: { fill: '#bde9e1', text: 'Autre' } }], 'invalid_request');
  await refused(author, Array.from({ length: 201 }, () => good()[1]), 'invalid_request');
  await refused(author, good(), 'write_scope_changed', { draftScope: randomUUID() });
  await refused(reader, good(), 'write_scope_changed', { draftScope: author.snapshot.draftScope });
  await refused(legacy, good(), 'invalid_request');

  await f.call(`${f.path}/private-workshop`, 200, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  await refused(author, good(), 'text_background_unavailable');
});
