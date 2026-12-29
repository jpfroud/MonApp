import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { groupBatchLimit, groupBatchOperations } from '../../server/group-batch.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const note = (at, fields = {}) => ({ id: randomUUID(), type: at % 3 ? 'sticky' : 'rect', x: at % 40 * 200, y: Math.floor(at / 40) * 200, w: 160, h: 160, text: `n${at}`, ...fields });
const regroup = (object, groupId, expectedGroupId = object.groupId ?? null, patch = {}) => ({ id: randomUUID(), kind: 'update', objectId: object.id, patch: { groupId, ...patch }, expectedGroupId });

async function workshop(t, objects) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor] = await Promise.all(['Inès', 'Maël'].map(name => account(app.url, name)));
  const call = async (person, path, method = 'GET', body) => {
    const { status, data } = await request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id } });
    assert.ok(status < 300, `${path} : ${status} ${data?.code}`);
    return data;
  };
  const { board: { id } } = await call(owner, '/api/boards/import', 'POST', { name: 'Groupes', objects });
  await call(owner, `/api/boards/${id}/share`, 'POST', { email: editor.email, role: 'editor' });
  const open = async person => {
    const live = connectBoard(app.url, id, person.cookie);
    await live.open;
    return { ...live, snapshot: await live.next(({ type }) => type === 'snapshot') };
  };
  const [mine, theirs] = [await open(owner), await open(editor)];
  const read = async () => call(owner, `/api/boards/${id}`);
  const groups = async () => (await read()).objects.map(({ groupId }) => groupId ?? null);
  /** Un grand groupe par seconde et par connexion : l’essai attend le suivant au lieu d’être refusé. */
  async function send(live, operations, type = 'op-batch-group', batch = randomUUID()) {
    for (;;) {
      const reply = await live.answer({ type, id: batch, draftScope: live.snapshot.draftScope, operations }, message => message.id === batch || message.opId === operations.at(-1).id || message.op?.id === operations.at(-1).id);
      if (reply.code !== 'rate_limited') return { ...reply, batch };
      await new Promise(resolve => setTimeout(resolve, 300));
    }
  }
  return { call, id, owner, mine, theirs, read, groups, send };
}

test('un grand groupe décrit chaque objet une fois, avec le groupe que la page voyait', () => {
  const [one, two] = [note(1), note(2)];
  const group = randomUUID();
  assert.equal(groupBatchOperations([regroup(one, group), regroup(two, group)]).length, 2);
  for (const input of [[], [{ ...regroup(one, group), expectedGroupId: undefined }], [regroup(one, group), regroup(one, group)],
    [regroup(one, group, null, { x: 4 })], [{ id: randomUUID(), kind: 'delete', objectId: one.id, expectedGroupId: null }], [{ ...regroup(one, group), expectedText: 'a' }],
    Array.from({ length: groupBatchLimit + 1 }, (_, at) => regroup(note(at), group))]) assert.throws(() => groupBatchOperations(input), { code: 'invalid_request' });
});

test('six cents objets se groupent, se dissocient et une demande renvoyée ne s’écrit qu’une fois', { timeout: 60_000 }, async t => {
  const objects = Array.from({ length: groupBatchLimit }, (_, at) => note(at, at === 7 ? { rotation: 30, rotationActive: true, type: 'rect' } : {}));
  const f = await workshop(t, objects);
  assert.equal(f.mine.snapshot.groupBatches, true);
  const group = randomUUID();
  const operations = objects.map((object, at) => regroup(object, group, null, at === 7 ? { rotation: 30, turned: true, rotationActive: false } : {}));
  const heard = [];
  f.theirs.socket.on('message', raw => heard.push(JSON.parse(raw)));
  const done = await f.send(f.mine, operations);
  assert.equal(done.type, 'op', done.message);
  await f.theirs.next(({ op }) => op?.id === operations.at(-1).id);
  const { operations: told } = heard.find(({ type }) => type === 'ops');
  assert.equal(told.length, groupBatchLimit);
  assert.deepEqual(Object.keys(told[0].op).sort(), ['id', 'kind', 'objectId', 'patch']);
  const before = await f.read();
  assert.ok(before.objects.every(({ groupId }) => groupId === group));
  assert.deepEqual([before.objects[7].turned, before.objects[7].rotation, before.objects[7].rotationActive], [true, 30, undefined]);
  // Rien d’autre ne change sur l’objet.
  assert.deepEqual({ ...before.objects[8], groupId: undefined }, { ...objects[8], groupId: undefined });
  const again = await f.send(f.mine, operations, undefined, done.batch);
  assert.equal(again.type, 'ack', again.message);
  assert.equal((await f.read()).revision, before.revision);
  const undone = await f.send(f.mine, objects.map((object, at) => regroup(object, null, group, at === 7 ? { rotation: 30, turned: true, rotationActive: false } : {})));
  assert.equal(undone.type, 'op', undone.message);
  assert.deepEqual(new Set(await f.groups()), new Set([null]));
});

test('un autre groupe posé juste avant, à l’aller ou à l’annulation, reste entier et rien n’est écrit', async t => {
  const objects = Array.from({ length: 240 }, (_, at) => note(at));
  const f = await workshop(t, objects);
  const [group, other] = [randomUUID(), randomUUID()];
  const five = objects.slice(100, 105);
  const theirs = async before => {
    const reply = await f.send(f.theirs, five.map(object => ({ id: randomUUID(), kind: 'update', objectId: object.id, patch: { groupId: before } })), 'op-batch');
    assert.equal(reply.code, undefined, reply.message);
  };
  await theirs(other);
  const kept = await f.groups();
  const refused = await f.send(f.mine, objects.map(object => regroup(object, group)));
  assert.equal(refused.code, 'group_changed');
  assert.deepEqual(await f.groups(), kept);
  assert.equal(kept.filter(value => value === other).length, 5);
  // Le même envoi, renvoyé, garde sa réponse.
  await theirs(null);
  assert.equal((await f.send(f.mine, objects.map(object => regroup(object, group)))).type, 'op');
  await theirs(other);
  const grouped = await f.groups();
  assert.equal((await f.send(f.mine, objects.map(object => regroup(object, null, group)))).code, 'group_changed');
  assert.deepEqual(await f.groups(), grouped);
});

test('un seul objet verrouillé, supprimé ou rangé dans une grille refuse tout le groupe', async t => {
  const objects = Array.from({ length: 230 }, (_, at) => note(at));
  const f = await workshop(t, objects);
  const single = async (live, operation) => {
    const op = { id: randomUUID(), ...operation };
    live.send({ type: 'op', draftScope: live.snapshot.draftScope, op });
    const reply = await live.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(reply.code, undefined, reply.message);
  };
  const refuse = async (code, chosen = objects) => {
    const before = await f.read();
    assert.equal((await f.send(f.mine, chosen.map(object => regroup(object, randomUUID(), null)))).code, code);
    const after = await f.read();
    assert.deepEqual([after.revision, after.objects], [before.revision, before.objects]);
  };
  const [target] = objects.slice(-2);
  await single(f.theirs, { kind: 'update', objectId: target.id, patch: { locked: true } });
  await refuse('object_locked');
  await single(f.theirs, { kind: 'update', objectId: target.id, patch: { locked: false } });
  const notes = objects.filter(({ type }) => type === 'sticky').slice(0, 2);
  await f.call(f.owner, `/api/boards/${f.id}/grid-areas`, 'POST', { id: randomUUID(), draftScope: f.mine.snapshot.draftScope, observedRevision: (await f.read()).revision,
    areas: [{ id: 'grille', expected: null, next: { x: 0, y: 90_000, w: 400, text: '', noteIds: notes.map(({ id }) => id) } }],
    notes: notes.map(({ id, x, y, w, h }) => ({ id, expected: { x, y, w, h, parentId: null } })) });
  await refuse('grid_area_managed');
  const free = objects.filter(object => !notes.includes(object));
  await single(f.theirs, { kind: 'delete', objectId: target.id });
  await refuse('object_not_found', free);
  assert.equal((await f.send(f.mine, free.filter(object => object !== target).map(object => regroup(object, 'ensemble', null)))).type, 'op');
});

test('des textes posés sous une grille se groupent et se dissocient, par la nouvelle demande comme par l’ancienne', async t => {
  const notes = [note(1), note(2)], texts = [0, 1].map(at => ({ id: randomUUID(), type: 'rect', x: 40 + at * 170, y: 90_700, w: 120, h: 80, text: `bloc ${at}` }));
  const f = await workshop(t, [...notes, note(4)]);
  await f.call(f.owner, `/api/boards/${f.id}/grid-areas`, 'POST', { id: randomUUID(), draftScope: f.mine.snapshot.draftScope, observedRevision: (await f.read()).revision,
    areas: [{ id: 'grille', expected: null, next: { x: 0, y: 90_000, w: 600, text: '', noteIds: notes.map(({ id }) => id) } }],
    notes: notes.map(({ id, x, y, w, h }) => ({ id, expected: { x, y, w, h, parentId: null } })) });
  for (const text of texts) {
    const op = { id: randomUUID(), kind: 'create', object: { ...text, frameParentId: 'grille' } };
    f.mine.send({ type: 'op', draftScope: f.mine.snapshot.draftScope, op });
    const reply = await f.mine.next(message => message.op?.id === op.id || message.opId === op.id || message.operations?.some(entry => entry.op?.id === op.id));
    assert.equal(reply.code, undefined, reply.message);
  }
  const state = async () => (await f.read()).objects.filter(({ id }) => texts.some(text => text.id === id));
  assert.deepEqual((await state()).map(({ frameParentId }) => frameParentId), ['grille', 'grille']);
  const outside = (await f.read()).objects.find(({ text }) => text === 'n4');
  for (const [group, before] of [['ensemble', null], [null, 'ensemble']]) {
    const reply = await f.send(f.mine, [...texts, outside].map(object => regroup(object, group, before)));
    assert.equal(reply.code, undefined, reply.message);
    assert.deepEqual((await state()).map(({ groupId, frameParentId }) => [groupId ?? null, frameParentId]), [[group, 'grille'], [group, 'grille']]);
  }
  const mixed = await f.send(f.mine, [texts[0], notes[0]].map(object => regroup(object, 'melange', null)));
  assert.equal(mixed.code, 'grid_area_managed');
});

test('le même geste renvoyé par l’autre demande, pendant une mise à jour, garde son reçu', async t => {
  const objects = Array.from({ length: 6 }, (_, at) => note(at));
  const f = await workshop(t, objects);
  for (const [first, second, group] of [['op-batch-group', 'op-batch', 'un'], ['op-batch', 'op-batch-group', 'deux']]) {
    const operations = objects.map(object => regroup(object, group, group === 'un' ? null : 'un'));
    const as = type => type === 'op-batch' ? operations.map(({ expectedGroupId, ...operation }) => operation) : operations;
    const done = await f.send(f.mine, as(first), first);
    assert.equal(done.code, undefined, done.message);
    const { revision } = await f.read();
    const again = await f.send(f.mine, as(second), second, done.batch);
    assert.equal(again.type, 'ack', `${second} : ${again.message}`);
    assert.equal((await f.read()).revision, revision);
  }
});
