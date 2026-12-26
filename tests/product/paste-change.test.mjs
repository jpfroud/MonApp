import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { pasteChangeInput, pasteChangeLimit } from '../../server/paste-change.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const note = (id, fields = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: id, ...fields });
const paragraph = (id, fields = {}) => ({ id, type: 'text', x: 0, y: 0, w: 320, h: 40, text: id, ...fields });
const create = object => ({ id: randomUUID(), kind: 'create', object });
const remove = objectId => ({ id: randomUUID(), kind: 'delete', objectId });

test('changing a paste removes its objects before laying the new ones', () => {
  const command = (operations, fields = {}) => ({ type: 'op-batch-paste-change', id: 'lot', draftScope: 'portee', observedRevision: 3, operations, ...fields });
  const swap = [remove('a'), remove('b'), create(paragraph('c'))];
  assert.equal(pasteChangeInput(command(swap)).operations.length, 3);
  const many = length => Array.from({ length }, (_, index) => create(paragraph(`p-${index}`)));
  assert.equal(pasteChangeInput(command([remove('a'), ...many(pasteChangeLimit - 1)])).operations.length, pasteChangeLimit);
  const update = { id: randomUUID(), kind: 'update', objectId: 'a', patch: { x: 1 } };
  for (const operations of [
    [remove('a')], [remove('a'), remove('b')], [create(note('a')), create(note('b'))],
    [create(note('c')), remove('a')], [remove('a'), create(note('c')), remove('b')],
    [remove('a'), update, create(note('c'))], [remove('a'), create(note('a'))],
    [{ ...remove('a'), expectedCreatedRevision: 1 }, create(note('c'))],
    [remove('a'), create({ ...note('c'), type: 'rect' })], [remove('a'), ...many(pasteChangeLimit)], 'collage',
  ]) assert.throws(() => pasteChangeInput(command(operations)), { status: 400 });
  for (const fields of [{ observedRevision: -1 }, { observedRevision: 1.5 }, { observedRevision: undefined }, { extra: 1 }]) {
    assert.throws(() => pasteChangeInput(command(swap, fields)), { status: 400 });
  }
});

async function board(t, objects) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, viewer] = await Promise.all(['Inès', 'Maël', 'Zoé'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body,
    headers: { 'X-Canevif-Account': user.id } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Collage', objects });
  assert.equal(imported.status, 201);
  const path = `/api/boards/${imported.data.board.id}`;
  for (const [user, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  }
  async function open(user) {
    const live = connectBoard(app.url, imported.data.board.id, user.cookie);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    assert.equal(snapshot.pasteChanges, true);
    return { ...live, draftScope: snapshot.draftScope };
  }
  const [writer, other, reader] = [await open(owner), await open(editor), await open(viewer)];
  async function scene() {
    const { data } = await call(owner, path);
    return { revision: data.revision, objects: new Map(data.objects.map(object => [object.id, object])) };
  }
  async function command(operations, observedRevision, socket = writer, received = 'op', scope = writer.draftScope) {
    const sent = { type: 'op-batch-paste-change', id: randomUUID(), draftScope: scope, observedRevision, operations };
    socket.send(sent);
    return socket.next(message => message.id === sent.id
      || message.type === received && (message.op?.id ?? message.opId) === operations.at(-1)?.id);
  }
  async function edit(fields, socket = other) {
    const op = { id: randomUUID(), ...fields };
    socket.send({ type: 'op', op });
    const reply = await socket.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(reply.type, 'op', reply.message);
  }
  async function refuse(operations, revision, code, socket = writer, scope = writer.draftScope) {
    const before = await scene();
    const reply = await command(operations, revision, socket, 'op', scope);
    assert.equal(reply.type, 'batch-error', JSON.stringify(reply));
    assert.equal(reply.code, code, reply.message);
    assert.deepEqual((await scene()).objects, before.objects, 'rien n’est remplacé');
  }
  return { call, command, edit, owner, path, reader, refuse, scene };
}

test('a paste changes its form in one gesture and takes back the previous one', { timeout: 15_000 }, async t => {
  const { command, reader, refuse, scene } = await board(t, [note('a'), note('b', { x: 184 }), note('reste', { x: 900 })]);
  const start = await scene();
  const swap = [remove('a'), remove('b'), create(paragraph('texte', { text: 'a\nb' }))];
  assert.equal(reader.draftScope, undefined, 'un lecteur ne reçoit pas de portée d’écriture');
  await refuse(swap, start.revision, 'invalid_request', reader, null);
  await refuse(swap, start.revision, 'write_scope_changed', reader);
  // La portée passe avant le contenu : un lecteur ne fait pas analyser son envoi.
  await refuse([], start.revision, 'write_scope_changed', reader);

  const seen = [];
  reader.socket.on('message', raw => seen.push(JSON.parse(String(raw))));
  assert.equal((await command(swap, start.revision)).type, 'op');
  const changed = await scene();
  assert.deepEqual([...changed.objects.keys()].sort(), ['reste', 'texte']);
  assert.equal(changed.revision, start.revision + 3);
  await reader.next(message => message.type === 'op' && message.op.id === swap.at(-1).id);
  assert.equal(seen.filter(message => message.type === 'ops').length, 1, 'les autres personnes voient un seul changement');

  assert.equal((await command(swap, start.revision, undefined, 'ack')).type, 'ack', 'une réponse perdue se rejoue sans rien refaire');
  assert.deepEqual(await scene(), changed);

  const back = [remove('texte'), create(start.objects.get('a')), create(start.objects.get('b'))];
  assert.equal((await command(back, changed.revision)).type, 'op');
  const undone = await scene();
  assert.deepEqual(new Map([...undone.objects].sort()), new Map([...start.objects].sort()), 'les mêmes objets reviennent');
  assert.equal((await command([remove('a'), remove('b'), create(paragraph('texte', { text: 'a\nb' }))], undone.revision)).type, 'op');
  assert.deepEqual([...(await scene()).objects.keys()].sort(), ['reste', 'texte']);
});

test('a paste someone changed or completed is never replaced', { timeout: 30_000 }, async t => {
  const names = ['texte', 'style', 'place', 'verrou', 'commentaire', 'reaction', 'lien', 'vote', 'prive', 'intact'];
  const { call, command, edit, owner, path, refuse, scene } = await board(t, [...names.map((id, index) => note(id, { x: index * 184 })),
    { id: 'forme', type: 'rect', x: 0, y: 900, w: 80, h: 80 }]);
  const { revision } = await scene();
  const swap = id => [remove(id), create(paragraph(`${id}-2`))];
  const now = async () => (await scene()).revision;

  await edit({ kind: 'update', objectId: 'texte', patch: { text: 'Complété' } });
  await edit({ kind: 'update', objectId: 'style', patch: { color: 'blue' } });
  await edit({ kind: 'update', objectId: 'place', patch: { x: 5_000 } });
  for (const id of ['texte', 'style', 'place']) await refuse(swap(id), revision, 'paste_form_changed');
  await edit({ kind: 'update', objectId: 'verrou', patch: { locked: true } });
  await refuse(swap('verrou'), await now(), 'object_locked');
  await refuse(swap('forme'), revision, 'invalid_request');
  await refuse(swap('absent'), revision, 'paste_form_changed');
  await refuse(swap('intact'), await now() + 1, 'paste_form_changed');
  await edit({ kind: 'delete', objectId: 'place' });
  await refuse(swap('place'), await now(), 'paste_form_changed');

  assert.equal((await call(owner, `${path}/comments`, 'POST', { text: 'À garder', objectId: 'commentaire' })).status, 201);
  await refuse(swap('commentaire'), await now(), 'paste_form_changed');
  const reactions = `${path}/sticky-reactions/reaction`;
  const { data: { createdRevision } } = await call(owner, `${reactions}?revision=${await now()}`);
  assert.equal((await call(owner, reactions, 'PUT', { createdRevision, kind: 'approve', present: true })).status, 200);
  await refuse(swap('reaction'), await now(), 'paste_form_changed');
  await edit({ kind: 'create', object: { id: 'fleche', type: 'connector', x: 0, y: 0, w: 10, h: 10, fromId: 'lien', toId: 'forme' } });
  await refuse(swap('lien'), await now(), 'paste_form_changed');

  const vote = randomUUID();
  const voting = body => call(owner, `${path}/voting`, 'POST', body);
  assert.equal((await voting({ action: 'start', id: vote, name: 'Priorités', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null })).status, 200);
  assert.equal((await voting({ action: 'vote', id: vote, expectedVersion: 0, votes: ['vote'] })).status, 200);
  await refuse(swap('vote'), await now(), 'paste_form_changed');
  // Même refus sans aucune voix : la réponse ne dit pas quels objets en ont reçu.
  await refuse(swap('intact'), await now(), 'paste_form_changed');
  assert.equal((await voting({ action: 'close', id: vote })).status, 200);

  const round = await call(owner, `${path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200, JSON.stringify(round.data));
  await refuse(swap('intact'), await now(), 'paste_change_private_workshop');
  assert.equal((await call(owner, `${path}/private-workshop`, 'POST', { action: 'close', roundId: round.data.round.id })).status, 200);
  assert.equal((await command(swap('intact'), await now())).type, 'op', 'un collage intact se remplace');
});
