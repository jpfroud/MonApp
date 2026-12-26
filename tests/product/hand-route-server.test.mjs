import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { turnedSelection } from '../../src/turn-selection.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const quiet = () => new Promise(resolve => { setTimeout(resolve, 350); });
const route = turn => ({ axis: 'x', turns: [[turn, 7]] });
const note = (x, y, fields) => ({ id: randomUUID(), type: 'sticky', text: '', x, y, w: 100, h: 100, color: '#ffe08a', ...fields });
const link = (from, to, fields) => ({ id: randomUUID(), type: 'connector', x: from.x + 50, y: from.y + 50, w: to.x - from.x, h: to.y - from.y,
  points: [{ x: 0, y: 0 }, { x: to.x - from.x, y: to.y - from.y }], fromId: from.id, toId: to.id, lineAnchors: 'outline', lineRoute: 'elbow', ...fields });
const gesture = (key, { id, x, y, w, h }, share = .3) => ({ type: 'object-motion', key, ids: [id], from: [x, y, w, h, 0], kind: 'route', values: [2, 4, 0, .5, .5, share, 7] });

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const sockets = [];
  t.after(async () => { await Promise.all(sockets.map(live => live.close())); await app.close(); await database.close(); });
  const [owner, editor, reader] = await Promise.all(['Lou', 'Jo', 'Ari'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path, { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Tracés', objects });
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  const { id } = imported.data.board, path = `/api/boards/${id}`;
  for (const [actor, role] of [[editor, 'editor'], [reader, 'viewer']]) assert.equal((await call(owner, `${path}/share`, 'POST', { email: actor.email, role })).status, 200);
  async function open(actor) {
    const live = connectBoard(app.url, id, actor.cookie, [['account', actor.id], ['objectMotions', '1']]);
    sockets.push(live);
    const frames = [];
    live.socket.on('message', raw => frames.push(String(raw)));
    await live.open;
    const { draftScope } = await live.next(({ type }) => type === 'snapshot');
    return { ...live, frames, draftScope,
      shape: async (line, patch) => {
        const op = { id: randomUUID(), kind: 'update', objectId: line.id, patch };
        live.send({ type: 'op', draftScope, op });
        return live.next(message => message.op?.id === op.id || message.opId === op.id);
      },
      starts: key => live.next(({ type, started }) => type === 'object-motions' && started.some(motion => motion.key === key)) };
  }
  const [host, writer, watcher] = await Promise.all([open(owner), open(editor), open(reader)]);
  return { url: app.url, owner, editor, reader, path, call, open, host, writer, watcher,
    saved: async line => (await call(owner, path)).data.objects.find(object => object.id === line.id) };
}

test('un connecteur verrouillé ne se façonne pas ; relié à un objet verrouillé, il se façonne sans le toucher', { timeout: 30_000 }, async t => {
  const [first, second, held] = [note(0, 0), note(400, 200), note(0, 100, { locked: true })];
  const [fixed, tied] = [link(first, second, { locked: true }), link(held, second)];
  const f = await fixture(t, [first, second, held, fixed, tied]);
  const before = await f.saved(held);
  for (const live of [f.writer, f.host]) {
    assert.equal((await live.shape(fixed, { handRoute: route(.3) })).code, 'object_locked');
    assert.equal((await live.shape(fixed, { points: fixed.points, lineAnchors: 'outline', handRoute: route(.3) })).code, 'object_locked');
  }
  assert.equal((await f.saved(fixed)).handRoute, undefined);
  f.writer.send(gesture(1, fixed));
  await quiet();
  assert.ok(!f.watcher.frames.some(raw => raw.includes('"key":1,')));

  f.writer.send(gesture(2, tied));
  await f.watcher.starts(2);
  assert.equal((await f.writer.shape(tied, { handRoute: route(.3) })).type, 'op');
  assert.deepEqual((await f.saved(tied)).handRoute, route(.3));
  assert.deepEqual(await f.saved(held), before);

  // Verrouillé pendant le geste : il s’efface chez les autres et ne s’enregistre plus.
  f.writer.send(gesture(3, tied, .6));
  const { started: [{ id }] } = await f.watcher.starts(3);
  assert.equal((await f.host.shape(tied, { locked: true })).type, 'op');
  await f.watcher.next(({ type, ended }) => type === 'object-motions' && ended.includes(id));
  assert.equal((await f.writer.shape(tied, { handRoute: route(.6) })).code, 'object_locked');
  assert.deepEqual((await f.saved(tied)).handRoute, route(.3));
});

test('en mode privé, aucun tracé en cours ne se montre, ni celui d’un trait privé', { timeout: 30_000 }, async t => {
  const [first, second] = [note(0, 0), note(400, 200)];
  const shared = link(first, second);
  const f = await fixture(t, [first, second, shared]);
  f.writer.send(gesture(1, shared));
  const { started: [{ id }] } = await f.watcher.starts(1);
  const round = body => f.call(f.owner, `${f.path}/private-workshop`, 'POST', body);
  const opened = await round({ action: 'start', anonymous: false, allowOthersToClose: false });
  assert.ok(opened.status < 300, JSON.stringify(opened.data));
  await f.watcher.next(({ type, ended }) => type === 'object-motions' && ended.includes(id));

  const roundId = opened.data.round?.id ?? opened.data.id;
  const secret = { id: randomUUID(), x: 10, y: 20, w: 143, h: 0 };
  const kept = await f.call(f.editor, `${f.path}/private-workshop`, 'POST', { action: 'save-note', roundId, noteId: secret.id, text: '', x: 10, y: 20,
    object: { type: 'arrow', w: 143, h: 0, color: '#33404b', lineEndArrow: 'arrow', points: [{ x: 143, y: 0 }, { x: 0, y: 0 }] } });
  assert.ok(kept.status < 300, JSON.stringify(kept.data));
  const others = [f.host, f.watcher], heard = others.map(({ frames }) => frames.length);
  f.writer.send(gesture(2, shared, .4));
  f.writer.send({ type: 'object-motion', key: 2, kind: 'route', values: [2, 4, 0, .5, .5, .45, 7] });
  await quiet();
  f.writer.send(gesture(3, secret));
  await quiet();
  others.forEach(({ frames }, index) => {
    assert.ok(!frames.some(raw => raw.includes(secret.id)), 'le trait privé reste inconnu');
    assert.ok(!frames.slice(heard[index]).some(raw => raw.includes('"route"')), 'aucun tracé ne part');
  });
  const late = await f.open(f.reader);
  await quiet();
  assert.ok(!late.frames.some(raw => raw.includes('"route"') || raw.includes(secret.id)));
});

test('la copie liée d’une zone garde le tracé façonné ; une page plus ancienne ne reçoit pas ce champ', { timeout: 30_000 }, async t => {
  const zone = { id: randomUUID(), type: 'frame', text: 'Zone', x: -50, y: -50, w: 700, h: 500 };
  const [first, second] = [note(0, 0, { frameParentId: zone.id }), note(400, 200, { frameParentId: zone.id })];
  const line = link(first, second, { frameParentId: zone.id, handRoute: route(.3) });
  const looks = { startTip: 'circle', endTip: 'diamond', dashGap: 'wide', bend: { x: .2, y: -.4 } };
  const curved = link(first, second, { frameParentId: zone.id, lineRoute: 'curve', lineStartArrow: 'arrow', lineEndArrow: 'arrow', linePattern: 'dashed', ...looks });
  const f = await fixture(t, [zone, first, second, line, curved]);
  const target = (await f.call(f.owner, '/api/boards/import', 'POST', { name: 'Copie', objects: [] })).data.board;
  const { draftScope } = (await f.call(f.owner, `/api/boards/${target.id}`)).data;
  const copies = `/api/boards/${target.id}/synced-copies`;
  const made = await f.call(f.owner, copies, 'POST', { id: randomUUID(), sourceBoardId: f.path.split('/').at(-1), sourceObjectId: zone.id, draftScope, x: 0, y: 0 });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const read = async (version, lineRoute = 'elbow') => {
    const { data } = await request(f.url, copies, { cookie: f.owner.cookie, headers: { 'X-Canevif-Account': f.owner.id,
      'X-Canevif-Projection': 'compact', 'X-Canevif-Frame-Projection': version } });
    return data.materials[0].content.framePreview.objects.find(object => object.type === 'connector' && object.lineRoute === lineRoute);
  };
  // Courbure, bouts et tirets : la même règle, une version plus tard.
  const { startTip, endTip, dashGap, bend, ...plain } = await read('11', 'curve');
  assert.deepEqual({ startTip, endTip, dashGap, bend }, looks);
  for (const version of ['2', '9', '10']) assert.deepEqual(await read(version, 'curve'), plain, `version ${version}`);
  assert.deepEqual(await read('11'), await read('10'));
  assert.deepEqual((await read('10')).handRoute, route(.3));
  const { handRoute: _shaped, ...before } = await read('10');
  for (const version of ['2', '5', '9']) assert.deepEqual(await read(version), before, `version ${version}`);
  assert.equal((await f.writer.shape(line, { handRoute: { ...route(.6), quarters: [1, 1] } })).type, 'op');
  assert.deepEqual((await read('10')).handRoute, { ...route(.6), quarters: [1, 1] });
  assert.equal((await f.writer.shape(line, { handRoute: { ...route(.6), quarters: [1, 4] } })).type, 'error');
});

test('un lot tourne aussi un trait libre façonné, puis l’annule', { timeout: 30_000 }, async t => {
  const card = note(0, 0);
  const free = { id: randomUUID(), type: 'arrow', x: 200, y: 0, w: 200, h: 100, points: [{ x: 0, y: 0 }, { x: 200, y: 100 }], lineRoute: 'elbow', handRoute: route(.3) };
  const f = await fixture(t, [card, free]);
  const batch = async patches => {
    const id = randomUUID(), operations = patches.map(([objectId, patch]) => ({ id: randomUUID(), kind: 'update', objectId, patch }));
    f.writer.send({ type: 'op-batch', id, draftScope: f.writer.draftScope, operations });
    return f.writer.next(message => message.id === id || message.batchId === id || message.op?.id === operations.at(-1).id);
  };
  for (const degrees of [90, -90]) {
    const objects = await Promise.all([card, free].map(f.saved)), places = turnedSelection(objects, { x: 200, y: 50 }, degrees);
    const answer = await batch([...places]);
    assert.equal(answer.code, undefined, answer.message);
    if (degrees === 90) assert.deepEqual((await f.saved(free)).handRoute, { axis: 'y', turns: [[.3, 7]] });
  }
  assert.deepEqual((await f.saved(free)).handRoute, free.handRoute);
  assert.ok((await batch([[card.id, { x: 5 }], [free.id, { handRoute: route(.6) }]])).code, 'seul, le tracé ne passe pas dans un lot de disposition');
});
