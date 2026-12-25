import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { callsDuring } from './database-calls.mjs'; // Avant le serveur : la base de l’essai y compte ses allers-retours.
import { createStore } from '../../server/store.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';
import { accepted, create as added, sticky, visitorWorkshop } from '../support/visitor-guests.mjs';

/**
 * Plafonds d’appels à la base, par geste, tels que PostgreSQL les ferait (lot 44, étape A). Un appel est un aller-retour attendu.
 * Les tâches de fond du serveur s’ajoutent au hasard : on retient le meilleur de trois passages, le premier apprenant les lectures.
 */
const ceilings = {
  créer: 5, déplacer: 5, écrire: 5, colorer: 5, supprimer: 5, rétablir: 5, voter: 12, commenter: 9, 'relire les droits': 5, 'ouvrir le tableau': 7,
  'lire le tableau en HTTP': 8, 'lecture d’un visiteur': 7, 'écriture d’un visiteur': 16,
  'coller 200': 10, 'grouper 200': 10, 'déplacer 200': 10, 'supprimer 200': 10, '600 objets et leur zone': 12,
  '32 personnes à la fois': 5, '32 gestes de quatre personnes': 5,
  'un visiteur colle 200': 20, 'un visiteur déplace 200': 20, 'un visiteur annule 200': 24,
};
/** Tâches de fond du serveur, réveillées par une horloge : elles tombent parfois pendant un geste, sans lui appartenir. */
const periodic = / < tick \S+ \d+|\bprune(?:Expired|DeletedObjects)\w* /u;
const measured = [];
async function atMost(t, name, work, repeats = 3) {
  let least = Infinity;
  for (let index = 0; index < repeats; index++) {
    const step = await work(index);
    const calls = (await callsDuring(async () => { await step(); await wait(15); }, { places: true })).filter(({ at }) => !periodic.test(at));
    if (calls.length < least) { least = calls.length; measured[name] = calls; }
  }
  t.diagnostic(`${name} : ${least} appels`);
  const detail = () => measured[name].map(({ steps, at }) => `[${steps.length}] ${steps.at(-1).slice(0, 110)} | ${at}`).join('\n');
  assert.ok(least <= ceilings[name], `${name} : ${least} appels, plafond ${ceilings[name]}\n${least <= ceilings[name] ? '' : detail()}`);
}
const note = (id, index = 0, extra = {}) => ({ id, type: 'sticky', x: index % 30 * 200, y: Math.floor(index / 30) * 200, w: 150, h: 132, text: `Note ${index}`, color: '#fff1aa', ...extra });
const create = object => ({ id: randomUUID(), kind: 'create', object });
const change = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const identifiers = count => Array.from({ length: count }, () => randomUUID());

test('each gesture of a member keeps its number of database calls, whatever the size of the batch', { timeout: 60_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const people = await Promise.all(['Nour', 'Luc'].map(name => account(app.url, name)));
  const [owner, editor] = people;
  const headers = { 'X-Canevif-Account': owner.id };
  const call = (path, body, method = body ? 'POST' : 'GET') => request(app.url, path, { cookie: owner.cookie, method, body, headers });
  const { data: { board } } = await call('/api/boards', { name: 'Atelier' });
  const path = `/api/boards/${board.id}`;
  assert.equal((await call(`${path}/share`, { email: editor.email, role: 'editor' })).status, 200);
  const live = [];
  t.after(async () => { for (const socket of live) await socket.close(); await app.close(); await database.close(); });
  async function open(person) {
    const socket = connectBoard(app.url, board.id, person.cookie);
    live.push(socket);
    await socket.open;
    return { ...socket, snapshot: await socket.next(({ type }) => type === 'snapshot') };
  }
  const [writer, reader] = [await open(owner), await open(editor)];
  const { draftScope } = writer.snapshot;
  const generations = new Map();
  writer.socket.on('message', raw => {
    const message = JSON.parse(raw);
    for (const { op, revision } of message.operations ?? [message]) if (op?.kind === 'create') generations.set(op.object.id, revision);
  });
  /** Envoie, puis attend que l’autre personne l’ait reçu. */
  async function sent(frame, last) {
    const received = Promise.race([reader.fresh(message => message.op?.id === last, 9000),
      writer.fresh(message => ['error', 'batch-error'].includes(message.type), 9000).then(error => assert.fail(JSON.stringify(error)))]);
    writer.send(frame);
    await received;
  }
  const one = operation => sent({ type: 'op', op: operation }, operation.id);
  const batch = async (type, operations) => {
    await wait(1050); // Un lot par seconde et par personne.
    return () => sent({ type, id: randomUUID(), draftScope, operations }, operations.at(-1).id);
  };

  const ids = identifiers(3);
  await atMost(t, 'créer', index => () => one(create(note(ids[index], index))));
  await atMost(t, 'déplacer', index => () => one(change(ids[index], { x: 40, y: 900 })));
  await atMost(t, 'écrire', index => () => one(change(ids[index], { text: 'Une idée à garder' })));
  await atMost(t, 'colorer', index => () => one(change(ids[index], { color: '#ffffff' })));
  await atMost(t, 'supprimer', index => () => one({ id: randomUUID(), kind: 'delete', objectId: ids[index] }));
  await atMost(t, 'rétablir', index => () => one(create(note(ids[index], index, { x: 40, y: 900, text: 'Une idée à garder', color: '#ffffff' }))));
  await atMost(t, 'commenter', index => async () => assert.equal((await call(`${path}/comments`, { objectId: ids[index], text: 'Oui', id: randomUUID() })).status, 201));
  await atMost(t, 'relire les droits', () => async () => assert.equal((await call(`${path}/membership`)).status, 200));
  await atMost(t, 'lire le tableau en HTTP', () => async () => assert.equal((await call(path)).status, 200));
  await atMost(t, 'ouvrir le tableau', () => async () => { await open(owner); });
  const vote = randomUUID();
  assert.equal((await call(`${path}/voting`, { action: 'start', id: vote, name: 'Que garder ?', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null })).status, 200);
  await atMost(t, 'voter', index => async () => assert.equal((await call(`${path}/voting`, { action: 'vote', id: vote, expectedVersion: index, votes: [ids[index]] })).status, 200));

  const lots = [identifiers(200), identifiers(200)];
  await atMost(t, 'coller 200', index => batch('op-batch-create', lots[index].map((id, at) => create(note(id, at)))), 2);
  await atMost(t, 'grouper 200', index => batch('op-batch', lots[index].map(id => change(id, { groupId: `groupe-${index}` }))), 2);
  await atMost(t, 'déplacer 200', index => batch('op-batch', lots[index].map((id, at) => change(id, { x: at * 3, y: 5000 }))), 2);
  await atMost(t, 'supprimer 200', index => batch('op-batch-delete', lots[index].map(objectId => ({ id: randomUUID(), kind: 'delete', objectId, expectedCreatedRevision: generations.get(objectId) }))), 2);
});

test('a gesture on six hundred objects does not call the database once per object', { timeout: 60_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const owner = await account(app.url, 'Nour');
  const objects = identifiers(599).map((id, index) => note(id, index));
  const { data: { board } } = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', headers: { 'X-Canevif-Account': owner.id }, body: { name: 'Grand atelier', objects } });
  const writer = connectBoard(app.url, board.id, owner.cookie);
  t.after(async () => { await writer.close(); await app.close(); await database.close(); });
  await writer.open;
  const { draftScope } = await writer.next(({ type }) => type === 'snapshot');
  const layout = parentId => ({ x: 0, y: 0, parentId });
  const zones = identifiers(3);
  await atMost(t, '600 objets et leur zone', async index => {
    if (index) await wait(1050);
    const parent = zones[index - 1] ?? null;
    const zone = { id: zones[index], type: 'frame', x: -100, y: -100, w: 6300, h: 4300, text: 'Zone' };
    const operations = [create(zone), ...objects.map(({ id, x, y }) => ({ ...change(id, { frameParentId: zone.id }), expectedFrameLayout: { ...layout(parent), x, y } }))];
    return async () => {
      const answer = writer.fresh(message => message.type === 'batch-error' || message.op?.id === operations.at(-1).id, 9000);
      writer.send({ type: 'op-batch-area', id: randomUUID(), draftScope, operations });
      assert.equal((await answer).code, undefined);
    };
  }, 2);
});

test('the gestures and the reading of a visitor keep their number of database calls', { timeout: 60_000 }, async t => {
  const { guest, scene } = await visitorWorkshop(t, [sticky(0, 0)]);
  await atMost(t, 'lecture d’un visiteur', () => async () => { assert.ok(await guest.read()); });
  await atMost(t, 'écriture d’un visiteur', index => async () => { await accepted(guest.edit([added(sticky(0, 400 + index * 200))])); }, 6);
  let pasted;
  let last;
  await atMost(t, 'un visiteur colle 200', index => {
    pasted = Array.from({ length: 200 }, (_, at) => sticky(at * 200, 2000 + index * 400));
    return async () => { last = await accepted(guest.edit(pasted.map(added))); };
  }, 2);
  await atMost(t, 'un visiteur déplace 200', async index => {
    const known = new Map((await guest.read()).contribution.edits.objects);
    const operations = pasted.map(({ id, y }) => ({ kind: 'update', objectId: id, createdRevision: known.get(id), expected: { y: y + index * 10 }, patch: { y: y + index * 10 + 10 } }));
    return async () => { last = await accepted(guest.edit(operations)); };
  }, 2);
  await atMost(t, 'un visiteur annule 200', () => async () => { last = await accepted(guest.history('undo', last.history.undo)); }, 2);
  assert.ok((await scene()).objects.length > 400);
});

test('thirty-two people writing at once cost one batch, not one reading each', { timeout: 60_000 }, async t => {
  const database = await temporaryDatabase();
  const store = createStore(database.path);
  t.after(async () => { store.close(); await database.close(); });
  const people = Array.from({ length: 32 }, (_, index) => {
    const user = store.createUser(`Personne ${index}`, `${randomUUID()}@example.test`, 'synthetic');
    const sessionHash = randomUUID().replaceAll('-', '').repeat(2);
    store.replaceSession(null, sessionHash, user.id, Date.now(), Date.now() + 600_000, 'password');
    return { ...user, sessionHash };
  });
  const [owner] = people;
  const { id: boardId } = store.createBoard(owner.id, 'Atelier');
  for (const person of people.slice(1)) store.grant(boardId, owner.id, person.email, 'editor');
  const scopes = people.map(person => store.snapshot(boardId, person.id).draftScope);
  const ids = identifiers(64);
  store.applyOperationBatch(boardId, owner.id, ids.map((id, index) => create(note(id, index))), randomUUID(), scopes[0]);
  const write = (name, author) => atMost(t, name, round => () => {
    const results = store.commitCanvasOperations(people.map((_, index) => {
      const { id: userId, sessionHash } = people[author(index)];
      return { boardId, userId, sessionHash, scope: scopes[author(index)], operation: change(ids[(index * 7 + round) % 64], { x: round * 10 + index }) };
    }));
    assert.ok(results.every(({ ok, value }) => ok && !value.rejection && !value.alone));
  });
  await write('32 personnes à la fois', index => index);
  await write('32 gestes de quatre personnes', index => index % 4);
});
