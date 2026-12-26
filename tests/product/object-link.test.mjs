import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { maxObjectLinkLength, normalizeObjectLink } from '../../server/object-link.mjs';
import { boardObjectInput, operationInput } from '../../server/validation.mjs';
import { copyObjects, readSelection, writeSelection } from '../../src/clipboard.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const original = { id: 'carton', type: 'sticky', x: 10, y: 20, w: 100, h: 75, text: 'Lien vers la notice' };
const pasted = 'HTTPS://Documentation.Example.test:443/café?clé=une%20fois#élément';
const canonical = 'https://documentation.example.test/caf%C3%A9?cl%C3%A9=une%20fois#%C3%A9l%C3%A9ment';
const update = (patch, id = randomUUID()) => ({ id, kind: 'update', objectId: original.id, patch });

test('object hyperlink normalization permits only unambiguous absolute HTTP or HTTPS navigation', () => {
  assert.equal(normalizeObjectLink(pasted), canonical);
  assert.equal(normalizeObjectLink(canonical), canonical);
  assert.equal(normalizeObjectLink('HTTP://[2001:db8::1]:8080/guide'), 'http://[2001:db8::1]:8080/guide');
  assert.equal(normalizeObjectLink('http://exemple.test:80'), 'http://exemple.test/');
  assert.equal(normalizeObjectLink('https://café.example.test'), 'https://xn--caf-dma.example.test/');
  const long = 'https://exemple.test/'.padEnd(maxObjectLinkLength, 'a');
  assert.equal(normalizeObjectLink(long), long);

  for (const invalid of [
    null, undefined, true, 123, {}, [], '', '/local', '#local', '//exemple.test/path', 'exemple.test',
    'https:exemple.test', 'https:/exemple.test', 'https:///exemple.test', 'httpſ://exemple.test', 'https://', 'https://#destination',
    'https://exemple.test:123456', 'https://exa%mple.test/', 'https://exemple.test/%Z9',
    'https://compte:preuve@exemple.test', 'https://compte@exemple.test', 'https://:preuve@exemple.test',
    'https://@exemple.test', 'https://%40exemple.test', 'https://exemple.test\\@autre.test',
    'https://exemple.test/\u0000x', 'https://exemple.test/x\t', 'https://exemple.test/é lément',
    ' https://exemple.test/', 'https://exemple.test/\u202eabc', 'https://exemple.test/\ud800',
    'javascript:void(0)', 'j\na\tvascript:void(0)', 'data:text/plain,test', 'vbscript:example',
    'file:///tmp/demo.txt', 'mailto:test@exemple.test', 'ftp://exemple.test/', 'blob:https://exemple.test/item',
    `${long}a`, `https://exemple.test/${'é'.repeat(340)}`,
  ]) assert.equal(normalizeObjectLink(invalid), undefined, `Unexpected navigation value ${JSON.stringify(invalid)?.slice(0, 100)}`);
});

test('object validation and portable clipboard preserve approved links and leave legacy objects valid', () => {
  const invalidLink = { ...original, linkUrl: 'javascript:void(0)' };
  assert.deepEqual(boardObjectInput(original), original);
  assert.equal(boardObjectInput({ ...original, linkUrl: pasted }).linkUrl, canonical);
  assert.equal(boardObjectInput({ ...original, linkUrl: null }).linkUrl, null);
  assert.equal(operationInput(update({ linkUrl: null })).patch.linkUrl, null);
  assert.throws(() => operationInput(update({ linkUrl: '' })), { code: 'invalid_request' });
  assert.throws(() => boardObjectInput(invalidLink), { code: 'invalid_request' });

  const fields = new Map();
  const transfer = { setData: (key, value) => fields.set(key, value), getData: (key) => fields.get(key) ?? '' };
  assert.throws(() => writeSelection(transfer, [invalidLink]), { code: 'invalid_request' });
  assert.equal(fields.size, 0);
  writeSelection(transfer, [{ ...original, linkUrl: pasted }]);
  assert.deepEqual(readSelection(transfer, ''), [{ ...original, linkUrl: canonical }]);
  const [copy] = copyObjects([{ ...original, linkUrl: pasted }]);
  assert.equal(copy.linkUrl, canonical);
  assert.notEqual(copy.id, original.id);
  assert.throws(() => readSelection({ getData: () => '' }, `Canevif/1\n${JSON.stringify([invalidLink])}`), { code: 'invalid_request' });
});

test('link operations respect collaborators and locks, merge independent fields, and persist set and clear', { timeout: 15_000 }, async (t) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
    await database.close();
  });
  const [owner, editor, commenter, viewer, outsider] = await Promise.all(
    ['Jo', 'Anne', 'Léo', 'Sora', 'Lou'].map(name => account(app.url, name)),
  );
  const call = (member, path, method = 'GET', body) => request(app.url, path, { cookie: member.cookie, method, body });
  const created = await call(owner, '/api/boards/import', 'POST', { name: 'Tableau de liens', objects: [original] });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const path = `/api/boards/${boardId}`;
  for (const [user, role] of [[editor, 'editor'], [commenter, 'commenter'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  }
  assert.equal((await call(outsider, path)).status, 404);

  const open = async user => {
    const live = connectBoard(app.url, boardId, user.cookie);
    sockets.push(live);
    await live.open;
    await live.next(message => message.type === 'snapshot');
    return live;
  };
  const [host, writer, observer, reviewer] = await Promise.all([open(owner), open(editor), open(viewer), open(commenter)]);
  const send = (socket, op) => socket.send({ type: 'op', op });
  const accepted = (socket, op) => socket.next(message => message.type === 'op' && message.op.id === op.id);
  const refused = (socket, op) => socket.next(message => message.type === 'error' && message.opId === op.id);
  for (const socket of [observer, reviewer]) {
    const op = update({ linkUrl: pasted });
    send(socket, op);
    assert.equal((await refused(socket, op)).code, 'forbidden');
  }

  const link = update({ linkUrl: pasted });
  const move = update({ x: 270 });
  send(writer, link);
  send(host, move);
  const [linked, moved] = await Promise.all([accepted(observer, link), accepted(observer, move)]);
  assert.deepEqual([linked.revision, moved.revision].sort(), [1, 2]);
  assert.equal(linked.op.patch.linkUrl, canonical);
  send(writer, update({ linkUrl: canonical }, link.id));
  const retry = await writer.next(message => message.type === 'ack' && message.opId === link.id);
  assert.equal(retry.revision, linked.revision);
  assert.deepEqual((await call(viewer, path)).data.objects, [{ ...original, x: 270, linkUrl: canonical }]);

  const invalid = update({ x: 55, linkUrl: 'data:text/html,no' });
  send(writer, invalid);
  assert.equal((await refused(writer, invalid)).code, 'invalid_request');
  assert.equal((await call(owner, path)).data.revision, 2);
  const lock = update({ locked: true });
  send(host, lock);
  await accepted(observer, lock);
  const mixed = update({ locked: false, linkUrl: null });
  send(writer, mixed);
  assert.equal((await refused(writer, mixed)).code, 'object_locked');
  const onLocked = update({ linkUrl: 'http://exemple.test/other' });
  send(host, onLocked);
  assert.equal((await refused(host, onLocked)).code, 'object_locked');
  const arrangement = update({ linkUrl: null });
  host.send({ type: 'op-batch', id: 'not-a-layout', operations: [arrangement] });
  assert.equal((await host.next(message => message.type === 'batch-error' && message.id === 'not-a-layout')).code, 'invalid_request');
  assert.equal((await call(owner, path)).data.revision, 3);

  for (const socket of sockets) await socket.close();
  await app.close();
  app = await startServer(database.path);
  const reopened = await open(owner);
  assert.deepEqual((await call(viewer, path)).data.objects, [{ ...original, x: 270, locked: true, linkUrl: canonical }]);
  const unlock = update({ locked: false });
  send(reopened, unlock);
  await accepted(reopened, unlock);
  const removal = update({ linkUrl: null });
  send(reopened, removal);
  assert.equal((await accepted(reopened, removal)).revision, 5);
  assert.deepEqual((await call(commenter, path)).data.objects, [{ ...original, x: 270, locked: false, linkUrl: null }]);
  await reopened.close();
  await app.close();
  app = await startServer(database.path);
  assert.equal((await call(viewer, path)).data.objects[0].linkUrl, null);
});

test('JSON board import and duplicate keep approved links as data and reject invalid destinations atomically', { timeout: 15_000 }, async (t) => {
  const app = await startServer(':memory:');
  t.after(() => app.close());
  const owner = await account(app.url, 'Zoé');
  const call = (path, method = 'GET', body) => request(app.url, path, { cookie: owner.cookie, method, body });
  const importBoard = (objects) => call('/api/boards/import', 'POST', { name: 'Archive de liens', objects });
  const denied = await importBoard([original, { ...original, id: 'bad', linkUrl: 'https://@exemple.test' }]);
  assert.equal(denied.status, 400);
  assert.deepEqual((await call('/api/boards')).data.boards, []);
  const portable = { ...original, linkUrl: canonical };
  const created = await importBoard([{ ...original, linkUrl: pasted }]);
  assert.equal(created.status, 201);
  const path = `/api/boards/${created.data.board.id}`;
  const selected = (await call(path)).data.objects;
  assert.deepEqual(selected, [portable]);
  const duplicated = await call(`${path}/duplicate`, 'POST', {});
  assert.equal(duplicated.status, 201);
  assert.deepEqual((await call(`/api/boards/${duplicated.data.board.id}`)).data.objects, [portable]);
  const roundTrip = await importBoard(JSON.parse(JSON.stringify(selected)));
  assert.deepEqual((await call(`/api/boards/${roundTrip.data.board.id}`)).data.objects, [portable]);
});
