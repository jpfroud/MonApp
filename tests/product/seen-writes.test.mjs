// Une écriture qui a attendu annonce ce que son auteur voyait : le serveur garde ce que quelqu’un d’autre a changé depuis.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { checkTableExtras, tableExtrasMark, textHash, writeTableExtras } from '../../server/table-extras.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const note = (id, fields = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: id, color: '#fff1a5', ...fields });
const remove = objectId => ({ id: randomUUID(), kind: 'delete', objectId });
const update = (objectId, patch, more) => ({ id: randomUUID(), kind: 'update', objectId, patch, ...more });

async function board(t, objects, params) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [camille, bob] = await Promise.all(['Camille', 'Bob'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id } });
  const imported = await call(camille, '/api/boards/import', 'POST', { name: 'Vu', objects });
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  const path = `/api/boards/${imported.data.board.id}`;
  assert.equal((await call(camille, `${path}/share`, 'POST', { email: bob.email, role: 'editor' })).status, 200);
  async function open(user) {
    const live = connectBoard(app.url, imported.data.board.id, user.cookie, params);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    assert.equal(snapshot.seenWrites && snapshot.operationLists, true);
    return { ...live, draftScope: snapshot.draftScope };
  }
  const [writer, other] = [await open(camille), await open(bob)];
  const scene = async () => {
    const { data } = await call(camille, path);
    return { revision: data.revision, objects: new Map(data.objects.map(object => [object.id, object])) };
  };
  const send = async (op, seen, socket = writer) => {
    socket.send({ type: 'op', op, draftScope: socket.draftScope, ...(seen && { seen }) });
    return socket.next(message => message.op?.id === op.id || message.opId === op.id);
  };
  const batch = async (type, operations, seen) => {
    const id = randomUUID();
    writer.send({ type, id, operations, draftScope: writer.draftScope, seen });
    return writer.next(message => message.id === id || message.op?.id === operations.at(-1).id || message.operations?.some(({ op }) => op.id === operations.at(-1).id));
  };
  return { writer, other, scene, send, batch, bob: op => send(op, undefined, other) };
}
const at = (revision, ...operations) => ({ writes: operations.map(({ id }) => [id, revision]) });

test('supprimer ou récrire ce que quelqu’un d’autre a changé depuis se refuse ; la dernière place donnée l’emporte', { timeout: 30_000 }, async t => {
  const { scene, send, bob } = await board(t, ['recrite', 'tranquille', 'deplacee', 'completee', 'ancienne'].map(id => note(id)));
  const { revision } = await scene();
  await bob(update('recrite', { text: 'Bob' }, { expectedText: 'recrite' }));
  await bob(update('deplacee', { x: 500 }));
  await bob(update('completee', { text: 'Bob' }, { expectedText: 'completee' }));
  await bob(update('ancienne', { text: 'Bob' }, { expectedText: 'ancienne' }));

  const late = remove('recrite');
  const refused = await send(late, at(revision, late));
  assert.deepEqual([refused.code, refused.objectIds], ['object_changed', ['recrite']]);
  assert.equal((await send(late, at(revision, late))).code, 'object_changed', 'renvoyée, la même réponse');
  const quiet = remove('tranquille');
  assert.equal((await send(quiet, at(revision, quiet))).type, 'op');
  const move = update('deplacee', { x: 40, y: 40 });
  assert.equal((await send(move, at(revision, move))).type, 'op');
  const rewrite = update('completee', { text: 'À l’aveugle' });
  assert.equal((await send(rewrite, at(revision, rewrite))).code, 'object_changed');
  const elsewhere = update('completee', { x: 40 });
  assert.equal((await send(elsewhere, at(revision, elsewhere))).type, 'op', 'une place n’efface pas un texte');
  // Une page en 1.0.3 n’en dit rien : rien ne change pour elle.
  assert.equal((await send(remove('ancienne'))).type, 'op');
  assert.deepEqual([...(await scene()).objects.values()].map(({ id, x, text }) => [id, x, text]).sort(), [['completee', 40, 'Bob'], ['deplacee', 40, 'deplacee'], ['recrite', 0, 'Bob']].sort());
});

test('un verrou posé depuis arrête l’absent ; un verrou qu’il voyait ne l’arrête pas', { timeout: 30_000 }, async t => {
  const { scene, send, bob } = await board(t, ['nouveau', 'deplace', 'connu'].map(id => note(id)));
  await bob(update('connu', { locked: true }));
  const { revision } = await scene();
  await bob(update('nouveau', { locked: true }));
  await bob(update('deplace', { locked: true }));
  for (const operation of [remove('nouveau'), update('deplace', { x: 90 })]) {
    const reply = await send(operation, at(revision, operation));
    assert.deepEqual([reply.code, reply.objectIds], ['object_locked', [operation.objectId]]);
  }
  const known = remove('connu');
  assert.equal((await send(known, at(revision, known))).type, 'op');
  assert.deepEqual([...(await scene()).objects.keys()].sort(), ['deplace', 'nouveau']);
});

test('la file d’une autre page du même compte ne passe pas sur un travail plus récent, mais suit ses propres écritures', { timeout: 30_000 }, async t => {
  const { scene, send } = await board(t, [note('repris'), note('suivi'), note('chaine')]);
  const { revision } = await scene();
  await send(update('repris', { x: 300 }));
  const stale = update('repris', { x: 10 });
  assert.equal((await send(stale, { ...at(revision, stale), own: true })).code, 'object_changed');
  const [first, second] = [update('suivi', { x: 10 }), update('suivi', { x: 20 })];
  assert.equal((await send(first, { ...at(revision, first), own: true })).type, 'op');
  assert.equal((await send(second, { own: true, writes: [[second.id, revision, [first.id]]] })).type, 'op');
  // Une écriture refusée au milieu de la file ne retourne pas la page contre elle-même ; celle d’un autre, au milieu, compte toujours.
  const [a, refusee, c] = [update('chaine', { x: 10 }), update('chaine', { text: 'perdu' }, { expectedText: 'faux' }), update('chaine', { x: 30 })];
  assert.equal((await send(a, { ...at(revision, a), own: true })).type, 'op');
  assert.equal((await send(refusee, { own: true, writes: [[refusee.id, revision, [a.id]]] })).code, 'text_changed');
  assert.equal((await send(c, { own: true, writes: [[c.id, revision, [a.id, refusee.id]]] })).type, 'op');
  // La page qui écrit elle-même : ses autres écritures ne la gênent pas.
  const live = update('repris', { x: 40 });
  assert.equal((await send(live, at(revision, live))).type, 'op');
  assert.deepEqual([...(await scene()).objects.values()].map(({ x }) => x), [40, 20, 30]);
});

test('une autre page du compte écrit entre deux gestes d’une file reprise : son travail reste ; une très longue file passe entière, sauf sur un texte récrit avant elle', { timeout: 30_000 }, async t => {
  const { scene, send } = await board(t, [note('a'), note('longue'), note('relue')]);
  const { revision } = await scene();
  await send(update('a', { text: 'Autre page' }, { expectedText: 'a' }));
  const [move, erase] = [update('a', { x: 40 }), remove('a')];
  assert.equal((await send(move, { ...at(revision, move), own: true })).type, 'op');
  assert.equal((await send(erase, { own: true, writes: [[erase.id, revision, [move.id]]] })).code, 'object_changed');
  await send(update('relue', { text: 'Téléphone' }, { expectedText: 'relue' }));
  const moves = [];
  for (let x = 1; x <= 22; x++) {
    const step = update('relue', { x });
    await send(step, { own: true, writes: [[step.id, revision, ...(moves.length ? [moves.slice(-20)] : [])]] });
    moves.push(step.id);
  }
  const late = remove('relue');
  assert.equal((await send(late, { own: true, writes: [[late.id, revision, moves.slice(-20)]] })).code, 'object_changed');
  const sent = [];
  for (let x = 1; x <= 26; x++) {
    const step = update('longue', { x });
    assert.equal((await send(step, { own: true, writes: [[step.id, revision, ...(sent.length ? [sent.slice(-20)] : [])]] })).type, 'op', String(x));
    sent.push(step.id);
  }
  const last = remove('longue');
  assert.equal((await send(last, { own: true, writes: [[last.id, revision, sent.slice(-20)]] })).type, 'op');
});

test('un lot nomme les objets à garder et n’écrit rien ; le reste repart sous un autre envoi', { timeout: 30_000 }, async t => {
  const { scene, batch, bob } = await board(t, ['a', 'b', 'c'].map((id, index) => note(id, { x: index * 200 })));
  const { revision } = await scene();
  await bob(update('b', { x: 900 }));
  const operations = ['a', 'b', 'c'].map(id => update(id, { x: 5, y: 5 }));
  const reply = await batch('op-batch', operations, { ...at(revision, ...operations), own: true });
  assert.deepEqual([reply.type, reply.code, reply.objectIds], ['batch-error', 'object_changed', ['b']]);
  const rest = operations.filter(({ objectId }) => objectId !== 'b');
  assert.notEqual((await batch('op-batch', rest, at(revision, ...rest))).type, 'batch-error');
  assert.deepEqual([...(await scene()).objects.values()].map(({ x }) => x), [5, 900, 5]);
});

test('une liste écrit chaque geste avec son reçu, son refus, et laisse passer seul celui qui en entraîne d’autres', { timeout: 30_000 }, async t => {
  const shape = { id: 'forme', type: 'rect', x: 0, y: 0, w: 80, h: 80 };
  const area = { id: 'zone', type: 'frame', x: 2000, y: 0, w: 400, h: 400, text: 'Zone' };
  const { writer, scene, bob } = await board(t, [note('a'), shape, area, note('gardee'), note('fin')]);
  const { revision } = await scene();
  await bob(update('gardee', { x: 700 }));
  const ops = [update('a', { x: 11 }), update('forme', { x: 12 }), update('zone', { x: 2100 }), update('gardee', { x: 13 }), update('disparue', { x: 1 }), update('fin', { x: 14 })];
  writer.send({ type: 'op-list', draftScope: writer.draftScope, ops, seen: { ...at(revision, ...ops), own: true } });
  const replies = await Promise.all(ops.map(op => writer.next(message => message.opId === op.id || message.op?.id === op.id || message.operations?.some(entry => entry.op.id === op.id))));
  assert.deepEqual(replies.map(({ code }) => code), [undefined, undefined, undefined, 'object_changed', 'object_not_found', undefined]);
  assert.deepEqual([...(await scene()).objects.values()].map(({ x }) => x), [11, 12, 2100, 700, 14]);
});

test('des listes trop rapprochées attendent leur tour : la plus récente garde le dernier mot', { timeout: 30_000 }, async t => {
  const ids = Array.from({ length: 96 }, (_, index) => `n${index}`);
  const { writer, scene } = await board(t, ids.map(id => note(id)));
  const lists = Array.from({ length: 9 }, (_, turn) => ids.map(id => update(id, { x: turn + 1 })));
  const answered = lists.flat().map(op => writer.next(message => message.opId === op.id || message.op?.id === op.id || message.operations?.some(entry => entry.op.id === op.id), 20_000));
  for (const ops of lists) writer.send({ type: 'op-list', draftScope: writer.draftScope, ops });
  const last = update('n0', { y: 77 });
  answered.push(writer.next(message => message.opId === last.id || message.op?.id === last.id || message.operations?.some(entry => entry.op.id === last.id), 20_000));
  writer.send({ type: 'op', draftScope: writer.draftScope, op: last });
  const refusals = (await Promise.all(answered)).filter(({ type }) => type === 'error');
  assert.deepEqual(refusals.map(({ code }) => code), []);
  const { objects } = await scene();
  assert.deepEqual([...new Set([...objects.values()].map(({ x }) => x))], [9]);
  assert.equal(objects.get('n0').y, 77);
});

test('une révision vue mal formée se refuse sans écrire', { timeout: 30_000 }, async t => {
  const { scene, send } = await board(t, [note('a')]);
  const before = await scene();
  for (const seen of [{}, { writes: [] }, { writes: [['x']] }, { writes: [['x', -1]] }, { writes: [['x', 1]], own: 1 }, { writes: Array.from({ length: 601 }, () => ['x', 1]) }, 3]) {
    assert.equal((await send(remove('a'), seen)).code, 'invalid_request');
  }
  assert.deepEqual(await scene(), before);
});

for (const own of [false, true]) test(`ce qu’un autre a écrit entre deux gestes de la même file ${own ? 'reprise ' : ''}n’est pas effacé`, { timeout: 30_000 }, async t => {
  const { scene, send, bob } = await board(t, [note('a')]);
  const { revision } = await scene();
  await bob(update('a', { text: 'Bob' }, { expectedText: 'a' }));
  const [move, erase] = [update('a', { x: 40 }), remove('a')];
  assert.equal((await send(move, { ...at(revision, move), ...(own && { own }) })).type, 'op');
  assert.equal((await send(erase, { writes: [[erase.id, revision, [move.id]]], ...(own && { own }) })).code, 'object_changed');
  assert.deepEqual([...(await scene()).objects.values()].map(({ x, text }) => [x, text]), [[40, 'Bob']]);
});

test('une zone et 300 objets se suppriment ensemble en disant ce que la page voyait', { timeout: 30_000 }, async t => {
  const area = { id: 'zone', type: 'frame', x: 0, y: 0, w: 4000, h: 4000, text: 'Zone' };
  const { scene, batch, bob } = await board(t, [area, ...Array.from({ length: 300 }, (_, index) => note(`n${index}`, { x: index % 20 * 180 + 20, y: Math.floor(index / 20) * 180 + 60, frameParentId: 'zone' }))]);
  const { revision, objects } = await scene();
  await bob(update('n7', { text: 'Bob' }, { expectedText: 'n7' }));
  const operations = [...objects.keys()].map(remove);
  const refused = await batch('op-batch-area', operations, at(revision, ...operations));
  assert.deepEqual([refused.code, refused.objectIds], ['object_changed', ['n7']]);
  const again = [...objects.keys()].filter(id => id !== 'zone').concat('zone').map(remove);
  const done = await batch('op-batch-area', again, at((await scene()).revision, ...again));
  assert.notEqual(done.type, 'batch-error', done.message);
  assert.equal((await scene()).objects.size, 0);
});

const pageOf106 = ['tableViews', 'dynamicTables', 'largeTables', 'tableColumns'].map(name => [name, '1']);
const grid = (points = []) => ({ id: randomUUID(), type: 'table', x: 0, y: 0, w: 400, h: 200, text: serializeTableText([['Tâche', 'Le'], ['Voir le guide', '']]), points: [{ x: 9500 * 256 + 1, y: 1 }, ...points] });

test('un style de tableau qui a attendu n’efface pas le fond ni le type posés depuis', { timeout: 30_000 }, async t => {
  const table = grid(), { scene, send, bob } = await board(t, [table], pageOf106), { revision } = await scene();
  const colored = [...table.points, { x: 9511 * 256 + 1, y: 3 }, { x: 100 * 256 + 255, y: 0xaabbcc }];
  assert.equal((await bob(update(table.id, { points: colored }))).type, 'op');
  const late = update(table.id, { points: [...table.points, { x: 9000 * 256 + 1, y: 300 }] }, { expectedTableExtras: tableExtrasMark(table.points) });
  assert.equal((await send(late, at(revision, late))).code, 'object_changed');
  assert.deepEqual((await scene()).objects.get(table.id).points, colored);
});

test('un texte de tableau renvoyé faute d’accusé est reconnu, même quand le serveur y a joint les mots', { timeout: 30_000 }, async t => {
  const words = writeTableExtras({ w: [[1, 0, textHash('Voir le guide'), [[8, 13, 3]]]] }), table = grid(words);
  const { writer, send, scene } = await board(t, [table], pageOf106.slice(0, 3));
  const write = update(table.id, { text: serializeTableText([['Tâche', 'Le'], ['Voir vite le guide', '']]) }, { expectedText: table.text });
  assert.equal((await send(write)).code, undefined);
  // `send` relirait la première réponse : celle-ci doit être neuve.
  const again = op => writer.answer({ type: 'op', op, draftScope: writer.draftScope }, message => message.opId === op.id);
  assert.equal((await again(write)).type, 'ack');
  assert.equal((await again({ ...write, patch: { text: serializeTableText([['Tâche', 'Le'], ['Autre', '']]) } })).code, 'operation_id_conflict');
  assert.equal((await scene()).objects.get(table.id).text, write.patch.text);
});

test('un texte qui a attendu garde le gras posé entre-temps, et se reconnaît encore après d’autres écritures', { timeout: 30_000 }, async t => {
  const block = (value, start, end) => writeTableExtras({ w: [[1, 0, textHash(value), [[start, end, 3]]]] }), table = grid();
  const { writer, scene, send, bob } = await board(t, [table], pageOf106), { revision } = await scene(), marker = table.points[0];
  assert.equal((await bob(update(table.id, { points: [marker, ...block('Voir le guide', 8, 13)] }))).type, 'op');
  const late = update(table.id, { text: serializeTableText([['Tâche', 'Le'], ['Voir vite le guide', '']]) }, { expectedText: table.text });
  assert.equal((await send(late, at(revision, late))).type, 'op');
  assert.deepEqual((await scene()).objects.get(table.id).points, [marker, ...block('Voir vite le guide', 13, 18)]);
  assert.equal((await bob(update(table.id, { points: [marker, ...block('Voir vite le guide', 0, 4)] }))).type, 'op');
  assert.equal((await writer.answer({ type: 'op', op: late, draftScope: writer.draftScope }, message => message.opId === late.id)).type, 'ack');
});

test('un texte et ses tailles renvoyés par une page 1.0.5 se reconnaissent après un gras posé entre les deux', { timeout: 30_000 }, async t => {
  const block = (value, start, end) => writeTableExtras({ w: [[1, 0, textHash(value), [[start, end, 3]]]] }), table = grid(block('Voir le guide', 8, 13));
  const { writer, scene, send, bob } = await board(t, [table], pageOf106.slice(0, 3)), marker = table.points[0], size = { x: 9000 * 256 + 1, y: 300 };
  const write = update(table.id, { text: serializeTableText([['Tâche', 'Le'], ['Voir vite le guide', '']]), points: [marker, size] }, { expectedText: table.text });
  assert.equal((await send(write)).code, undefined);
  assert.equal((await bob(update(table.id, { points: [marker, size, ...block('Voir vite le guide', 0, 4)] }))).code, undefined);
  const again = op => writer.answer({ type: 'op', op, draftScope: writer.draftScope }, message => message.opId === op.id);
  assert.equal((await again(write)).type, 'ack');
  assert.equal((await again({ ...write, patch: { ...write.patch, points: [marker] } })).code, 'operation_id_conflict');
  assert.equal((await scene()).objects.get(table.id).text, write.patch.text);
});

test('un style joint par le serveur ne remplace pas un fond changé juste avant l’écriture', () => {
  const table = grid(), changed = { ...table, points: [...table.points, { x: 100 * 256 + 255, y: 0xaabbcc }] };
  const sent = { patch: { text: 'neuf', points: table.points }, expectedText: table.text, joinedPoints: true, expectedTableExtras: tableExtrasMark(table.points, true) };
  assert.throws(() => checkTableExtras(sent, changed), { code: 'text_changed' });
  assert.doesNotThrow(() => checkTableExtras(sent, table));
  assert.doesNotThrow(() => checkTableExtras(sent, { ...changed, text: 'autre' }), 'le texte dépassé se juge ensuite, avec son message');
});
