import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createObjectMotions, motionInput, motionLifetime, motionReminder, motionRoomIdLimit, motionStreamLimit } from '../../server/object-motions.mjs';
import { motionIdLimit, motionPlaceLimit } from '../../server/motion-limits.mjs';
import { sticky, visitorServer } from '../support/visitor-guests.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const negotiated = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Nesting': '1', 'X-Canevif-Outline-Objects': '1' };
const object = (type, fields = {}) => ({ id: randomUUID(), type, text: '', x: 20, y: 30, w: 200, h: 140, ...fields });
const origin = ({ x, y, w, h }) => [x, y, w, h, 0];
const started = (key, objects, x, y) => ({ type: 'object-motion', key, ids: objects.map(({ id }) => id), from: origin(objects[0]), kind: 'at', values: [x, y] });
const quiet = () => new Promise(resolve => { setTimeout(resolve, 350); });

async function ok(promise) {
  const { status, data } = await promise;
  assert.ok(status < 300, JSON.stringify(data));
  return data;
}

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
    await database.close();
  });
  const [owner, editor, second, reader] = await Promise.all(['Lou', 'Jo', 'Sam', 'Ari'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path,
    { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id, ...negotiated } });
  const { board: { id } } = await ok(call(owner, '/api/boards/import', 'POST', { name: 'Gestes', objects }));
  const path = `/api/boards/${id}`;
  const grant = (actor, role) => ok(call(owner, `${path}/share`, 'POST', { email: actor.email, role }));
  for (const [actor, role] of [[editor, 'editor'], [second, 'editor'], [reader, 'viewer']]) await grant(actor, role);
  async function open(actor, supported = true) {
    const live = connectBoard(app.url, id, actor.cookie, [['account', actor.id], ...(supported ? [['objectMotions', '1']] : [])]);
    sockets.push(live);
    live.wire = '';
    live.motions = [];
    live.socket.on('message', raw => {
      live.wire += `${raw}\n`;
      const message = JSON.parse(raw);
      if (message.type === 'object-motions') live.motions.push(message);
    });
    await live.open;
    live.snapshot = await live.next(({ type }) => type === 'snapshot');
    const seen = async (found, timeout = 4000) => {
      for (const until = Date.now() + timeout; Date.now() < until; await new Promise(resolve => { setTimeout(resolve, 15); })) {
        for (const frame of live.motions) { const result = found(frame); if (result) return result; }
      }
      throw new Error('Geste non reçu');
    };
    live.starts = key => seen(({ started: list }) => list.find(motion => motion.key === key));
    live.moves = (id, values) => seen(({ moved }) => moved.find(([stream, place]) => stream === id && String(place) === String(values)));
    live.ends = id => seen(({ ended, reset, started: list }) => ended.includes(id) || reset && !list.some(motion => motion.id === id));
    return live;
  }
  async function cover(action, source) {
    const outline = `${path}/presentation-outline`;
    const scene = await ok(call(owner, path));
    const plan = async () => (await ok(call(owner, outline))).outline;
    let step = (await plan()).steps.find(({ id }) => id === source.id);
    if (!step) {
      await ok(call(owner, outline, 'PATCH', { action: 'add', objectId: source.id, kind: source.type, observedRevision: scene.revision,
        expectedVersion: (await plan()).version, draftScope: scene.draftScope }));
      step = (await plan()).steps.find(({ id }) => id === source.id);
    }
    await ok(call(owner, `${outline}/covers`, 'PATCH', { action, objectId: source.id, generation: step.generation, draftScope: scene.draftScope }));
  }
  return { app, id, path, owner, editor, second, reader, call, grant, open, cover, workshop: body => ok(call(owner, `${path}/private-workshop`, 'POST', body)) };
}

test('a move reaches live readers without ever becoming a change, and stops with the gesture, the right or the connection', { timeout: 30_000 }, async t => {
  const [note, other] = [object('sticky'), object('sticky', { x: 400 })];
  const f = await fixture(t, [note, other]);
  const [writer, host, reader, former] = await Promise.all([f.open(f.editor), f.open(f.owner), f.open(f.reader), f.open(f.second, false)]);
  assert.equal(writer.snapshot.objectMotions, true);
  assert.equal(former.snapshot.objectMotions, undefined);
  writer.send(started(1, [note, other], 60, 70));
  const stream = await reader.starts(1);
  assert.deepEqual([stream.ids, stream.kind, stream.values], [[note.id, other.id], 'at', [60, 70]]);
  assert.ok(!JSON.stringify(reader.motions).includes(f.editor.id), 'le geste ne dit pas qui le fait');
  writer.send({ type: 'object-motion', key: 1, kind: 'at', values: [90, 95] });
  await host.moves(stream.id, [90, 95]);
  assert.ok(!JSON.stringify(host.motions.at(-1)).includes(note.id), 'les objets ne partent qu’une fois');
  const late = await f.open(f.reader);
  assert.deepEqual((await late.starts(1)).values, [90, 95], 'qui arrive voit le geste en cours');

  reader.send(started(2, [note], 500, 500));
  await quiet();
  for (const live of [writer, host, reader]) assert.ok(!live.motions.some(({ started: list }) => list.some(({ key }) => key === 2)), 'un lecteur n’annonce rien');
  assert.ok(!former.wire.includes('object-motion'));
  const saved = await ok(f.call(f.owner, f.path));
  assert.equal(saved.revision, writer.snapshot.revision);
  assert.equal(saved.objects.find(({ id }) => id === note.id).x, note.x);

  // La place enregistrée arrive avant la fin du geste.
  const operation = { id: randomUUID(), kind: 'update', objectId: note.id, patch: { x: 90, y: 95 } };
  writer.send({ type: 'op', op: operation });
  writer.send({ type: 'object-motion' });
  await reader.ends(stream.id);
  assert.ok(reader.wire.indexOf(operation.id) > 0 && reader.wire.indexOf(operation.id) < reader.wire.indexOf(`"ended":[${stream.id}]`));

  writer.send(started(3, [note], 1, 1));
  const second = await host.starts(3);
  await f.grant(f.editor, 'viewer');
  await host.ends(second.id);
  await f.grant(f.editor, 'editor');
  const returning = await f.open(f.editor);
  returning.send(started(4, [note], 2, 2));
  const third = await host.starts(4);
  returning.socket.terminate();
  await host.ends(third.id);
});

test('locks, hidden steps, removals and private rounds hold back a move', { timeout: 30_000 }, async t => {
  const [note, fixed] = [object('sticky'), object('rect', { x: 500, locked: true })];
  const f = await fixture(t, [note, fixed]);
  const [writer, host, reader] = await Promise.all([f.open(f.editor), f.open(f.owner), f.open(f.reader)]);
  const everyone = [writer, host, reader];
  const refused = async (key, objects) => {
    writer.send(started(key, objects, 700, 700));
    await quiet();
    for (const live of everyone) assert.ok(!live.motions.some(({ started: list }) => list.some(motion => motion.key === key)), `geste ${key}`);
  };
  await refused(1, [fixed]);
  await refused(2, [note, fixed]);
  await refused(3, [{ ...note, id: randomUUID() }]);

  // Un verrou posé pendant le geste l’arrête : au plus tard à la relecture suivante.
  writer.send(started(4, [note], 40, 40));
  const held = await reader.starts(4);
  host.send({ type: 'op', op: { id: randomUUID(), kind: 'update', objectId: note.id, patch: { locked: true } } });
  await reader.ends(held.id);
  host.send({ type: 'op', op: { id: randomUUID(), kind: 'update', objectId: note.id, patch: { locked: false } } });
  await quiet();

  await f.cover('hide', note);
  await refused(5, [note]);
  await f.cover('reveal', note);
  writer.send(started(6, [note], 40, 40));
  const shown = await reader.starts(6);
  await f.cover('hide', note);
  await reader.ends(shown.id);
  await f.cover('reveal', note);

  writer.send(started(7, [note], 41, 41));
  const open = await reader.starts(7);
  await f.workshop({ action: 'start', anonymous: false, allowOthersToClose: false });
  await reader.ends(open.id);
  await refused(8, [note]);
  const late = await f.open(f.reader);
  await quiet();
  assert.equal(late.motions.length, 0);
});

test('an editing guest sees and shows moves; a reading guest and a private round show nothing', { timeout: 30_000 }, async t => {
  const server = await visitorServer(t);
  const owner = await server.account('lou.atelier@example.test');
  const [note, fixed] = [sticky(0, 0), { ...sticky(300, 0), locked: true }];
  const boardId = await server.board(owner, 'Gestes', [note, fixed]);
  const guest = await server.guest(await server.link(owner, boardId));
  const live = await guest.live();
  live.send({ type: 'visitor-identity', name: 'Ana', animal: 'cat' });
  assert.equal((await live.next(({ type }) => type === 'visitor-self')).motions, 2);
  live.send({ type: 'visitor-motion-watch' });
  const member = await server.member(owner, boardId, '&objectMotions=1');
  member.send(started(11, [note], 30, 30));
  const seen = await live.next(({ type, started: list }) => type === 'visitor-motions' && list.some(({ key }) => key === 11));
  assert.ok(!JSON.stringify(seen).includes(owner.id));
  const [{ id }] = seen.started;
  member.send({ type: 'object-motion', key: 11, kind: 'at', values: [35, 36] });
  await live.next(({ type, moved }) => type === 'visitor-motions' && moved.some(([stream, values]) => stream === id && values[0] === 35));
  member.send({ type: 'object-motion' });
  await live.next(({ type, ended }) => type === 'visitor-motions' && ended.includes(id));

  live.send({ ...started(12, [fixed], 1, 1), type: 'visitor-motion' });
  await quiet();
  live.send({ ...started(13, [note], 55, 56), type: 'visitor-motion' });
  const shown = await member.next(({ type, started: list }) => type === 'object-motions' && list.some(({ key }) => key === 13));
  assert.deepEqual(shown.started[0].values, [55, 56]);
  assert.ok(!JSON.stringify(member.frames).includes('"key":12'));
  await ok(server.call(`/api/boards/${boardId}/private-workshop`, { ...owner, method: 'POST', body: { action: 'start', anonymous: false, allowOthersToClose: false } }));
  await member.next(({ type, ended }) => type === 'object-motions' && ended.includes(shown.started[0].id));
  live.send({ ...started(14, [note], 57, 58), type: 'visitor-motion' });
  await quiet();
  assert.ok(!JSON.stringify(member.frames).includes('"key":14'));

  // Un lien en lecture n’a pas de présence : son geste ne part pas.
  const shared = sticky(0, 0);
  const second = await server.board(owner, 'Lecture', [shared]);
  const host = await server.member(owner, second, '&objectMotions=1');
  const reader = await (await server.guest(await server.link(owner, second, ''), { contributes: false })).live();
  reader.send({ ...started(15, [shared], 5, 5), type: 'visitor-motion' });
  host.send(started(16, [shared], 6, 6));
  await host.next(({ type, started: list }) => type === 'object-motions' && list.some(({ key }) => key === 16));
  await quiet();
  assert.ok(!JSON.stringify(host.frames).includes('"key":15'));
  assert.ok(!reader.frames.some(({ type }) => type === 'visitor-motions'));
});

test('the last member leaving gives guests their objects back, and the next move is a new one', { timeout: 30_000 }, async t => {
  const server = await visitorServer(t);
  const owner = await server.account('lou.atelier@example.test');
  const notes = [sticky(0, 0), sticky(300, 0), sticky(600, 0)];
  const boardId = await server.board(owner, 'Gestes', notes);
  const live = await (await server.guest(await server.link(owner, boardId))).live();
  live.send({ type: 'visitor-identity', name: 'Ana', animal: 'cat' });
  live.send({ type: 'visitor-motion-watch' });
  const member = await server.member(owner, boardId, '&objectMotions=1');
  member.send({ ...started(21, notes, 0, 0), kind: 'places', values: notes.map(({ x, y, w, h }) => [x + 9, y, w, h, 0, null]) });
  const [{ id }] = (await live.next(({ type, started: list }) => type === 'visitor-motions' && list.length)).started;
  member.ws.terminate();
  await live.next(({ type, ended }) => type === 'visitor-motions' && ended.includes(id));
  const back = await server.member(owner, boardId, '&objectMotions=1');
  back.send(started(22, [notes[1]], 40, 40));
  const again = await live.next(({ type, started: list, moved }) => type === 'visitor-motions' && (moved.length || list.some(({ key }) => key === 22)));
  assert.equal(again.moved.length, 0);
  assert.notEqual(again.started[0].id, id);
});

test('moves are read strictly', () => {
  const read = (input, bytes = 100) => motionInput(input, bytes);
  const base = { key: 1, ids: ['a', 'b'], from: [0, 0, 10, 10, 0], kind: 'at', values: [1.26, 2] };
  assert.deepEqual(read(base).values, [1.3, 2]);
  assert.deepEqual(read({ ...base, kind: 'stretch', values: [7, 0, 0, 0, 0, 1, 1] }).values, [7, 0, 0, 0, 0, 1, 1]);
  assert.deepEqual(read({}), {});
  assert.deepEqual(read({ key: 4 }), { key: 4 });
  const place = [0, 0, 10, 10, 0, null];
  for (const wrong of [{ key: -1 }, { key: 'x' }, { ids: [] }, { ids: ['a', 'a'] }, { ids: ['a b'] }, { ids: 'ab' }, { from: [1] }, { from: [0, 0, 1, 1, NaN] },
    { values: [1] }, { values: [1, 1e9] }, { values: ['1', 2] }, { kind: 'constructor', values: [] }, { kind: 'turn', values: [0, 0, 500] },
    { kind: 'scale', values: [7, 0, 0, 0, 0, 1, 1] }, { kind: 'stretch', values: [8, 0, 0, 0, 0, 1, 1] }, { kind: 'places', values: [place] }, { kind: 'places', values: [place, [0, 0, 1, 1, 0, -2]] },
    { kind: 'places', values: [place, [0, 0, 1, 1, 0, 0.01]] }, { kind: 'scale', values: [0, 0, 0, 0, 0, 0, 0] }, { kind: 'scale', values: [0, 0, 0, 0, 0, -5, 9] },
    { ids: Array.from({ length: motionIdLimit + 1 }, (_, index) => `n${index}`) }]) {
    assert.equal(read({ ...base, ...wrong }), undefined, JSON.stringify(wrong).slice(0, 80));
  }
  assert.equal(read(base, 1e6), undefined);
  const many = Array.from({ length: motionPlaceLimit + 1 }, (_, index) => `n${index}`);
  assert.equal(read({ ...base, ids: many, kind: 'places', values: many.map(() => place) }), undefined);
});

test('moves are bounded in number and rate, keep the last place and expire without news', () => {
  const motions = createObjectMotions();
  const start = (key, count, x = 0) => ({ key, ids: Array.from({ length: count }, (_, index) => `n${index}`), from: [0, 0, 1, 1, 0], kind: 'at', values: [x, 0] });
  motions.update('jo', 'onglet', start(1, 200), 0);
  const [{ id }] = motions.flush(0, () => true).started;
  for (const x of [1, 2, 3]) motions.update('jo', 'onglet', { key: 1, kind: 'at', values: [x, 0] }, 50);
  assert.deepEqual(motions.flush(100, () => true).moved, [[id, [3, 0]]]);
  assert.equal(motions.flush(200, () => true), null, 'rien de nouveau, rien d’envoyé');
  // Un autre onglet ne pilote pas ce geste, un autre numéro non plus.
  motions.update('jo', 'ailleurs', { key: 1, kind: 'at', values: [9, 9] }, 210);
  motions.update('jo', 'onglet', { key: 2, kind: 'at', values: [9, 9] }, 210);
  assert.equal(motions.flush(210, () => true), null);
  // Reprendre aussitôt un grand choix ne renvoie pas sa liste à chaque passage.
  motions.update('jo', 'onglet', start(3, 200), 220);
  assert.deepEqual(motions.flush(220, () => true), { type: 'object-motions', started: [], moved: [], ended: [id] });
  assert.equal(motions.flush(1100, () => true).started.length, 1);
  assert.equal(motions.flush(1100 + motionLifetime, () => true).ended.length, 1);
  motions.flush(20_000, () => true);
  assert.equal(motions.idle, true);

  for (let index = 0; index < motionStreamLimit + 5; index += 1) motions.update(`p${index}`, 'onglet', start(1, 1), 30_000);
  assert.equal(motions.flush(30_000, () => true).started.length, motionStreamLimit);
  motions.clearAll();
  motions.flush(30_100, () => true);
  for (let index = 0; index < 10; index += 1) motions.update(`g${index}`, 'onglet', start(1, motionIdLimit), 40_000);
  motions.update('petit', 'onglet', start(1, 3), 40_000);
  // Ce qu’un envoi ne peut pas porter part au suivant ; un petit geste passe malgré les grands choix.
  const shown = [40_000, 40_100, 40_200].flatMap(time => motions.flush(time, () => true)?.started ?? []);
  assert.equal(shown.length, motionRoomIdLimit / motionIdLimit + 1);
  assert.equal(shown.filter(({ ids }) => ids.length === 3).length, 1);
});

test('a still move is repeated so that a lost ending cannot last, and two rooms never share a number', () => {
  const [first, second] = [createObjectMotions(), createObjectMotions()];
  const move = { key: 1, ids: ['a'], from: [0, 0, 1, 1, 0], kind: 'at', values: [1, 2] };
  first.update('jo', 'onglet', move, 0);
  second.update('jo', 'onglet', move, 0);
  const [{ id, values }] = first.flush(0, () => true).started;
  assert.notEqual(second.flush(0, () => true).started[0].id, id);
  first.update('jo', 'onglet', { key: 1 }, 2000);
  assert.equal(first.flush(motionReminder - 1, () => true), null);
  assert.deepEqual(first.flush(motionReminder, () => true).moved, [[id, [1, 2]]]);
  assert.notEqual(first.shown()[0].values, values, 'le rappel part aussi vers les visiteurs');
});

test('une place lâchée se dit gardée, un geste abandonné non, et une base lente n’efface pas le geste', () => {
  const motions = createObjectMotions();
  const move = (key, ids) => ({ key, ids, from: [0, 0, 1, 1, 0], kind: 'at', values: [5, 5] });
  assert.deepEqual(motionInput({ kept: true }, 20), { kept: true });
  assert.deepEqual(motionInput({ kept: 'oui' }, 20), {});
  const source = { saving: 0 };
  motions.update('jo', source, move(1, ['a']), 0);
  const [{ id: first, kept }] = motions.flush(0, () => true).started;
  assert.equal(kept, undefined);
  // Le geste suivant remplace le premier, déjà lâché : les autres le laissent où il est.
  motions.update('jo', source, { ...move(2, ['b']), kept: true }, 100);
  const next = motions.flush(100, () => true);
  assert.deepEqual([next.ended, next.kept, next.started[0].kept], [[first], [first], undefined]);
  source.saving = 1;
  assert.notEqual(motions.flush(100 + 3 * motionLifetime, () => true)?.ended.length, 1, 'son enregistrement attend encore la base');
  source.saving = 0;
  motions.update('jo', source, {}, 200 + 3 * motionLifetime);
  const abandoned = motions.flush(200 + 3 * motionLifetime, () => true);
  assert.equal(abandoned.ended.length, 1);
  assert.equal(abandoned.kept, undefined);
});

test('un geste lâché le dit une fois à tous, et à qui arrive ensuite', () => {
  const motions = createObjectMotions();
  assert.deepEqual(motionInput({ key: 1, dropped: true }, 20), { key: 1, dropped: true });
  motions.update('jo', 'onglet', { key: 1, ids: ['a'], from: [0, 0, 1, 1, 0], kind: 'at', values: [5, 5] }, 0);
  const [{ id }] = motions.flush(0, () => true).started;
  motions.update('jo', 'ailleurs', { key: 1, dropped: true }, 50);
  assert.equal(motions.flush(50, () => true), null);
  motions.update('jo', 'onglet', { key: 1, dropped: true }, 100);
  assert.deepEqual(motions.flush(100, () => true), { type: 'object-motions', started: [], moved: [[id, [5, 5]]], ended: [], dropped: [id] });
  motions.update('jo', 'onglet', { key: 1, dropped: true }, 150);
  assert.equal(motions.flush(150, () => true), null);
  assert.deepEqual(motions.current().dropped, [id]);
});

test('a paused or expired move asks for no reading', () => {
  const motions = createObjectMotions();
  const begin = (owner, ids, time) => motions.update(owner, owner, { key: 1, ids, from: [0, 0, 1, 1, 0], kind: 'at', values: [1, 1] }, time);
  begin('Lou', Array.from({ length: 400 }, (_, index) => `grand-${index}`), 0);
  begin('Jo', ['petit'], 0);
  assert.equal(motions.asked(0).flatMap(({ ids }) => ids).length, 401);
  motions.flush(0, ({ owner }) => owner === 'Jo');
  assert.deepEqual(motions.asked(100).flatMap(({ ids }) => ids), ['petit'], 'refusé, le grand choix attend deux secondes avant d’être relu');
  assert.equal(motions.asked(2000).flatMap(({ ids }) => ids).length, 401);
  assert.deepEqual(motions.asked(motionLifetime).flatMap(({ ids }) => ids), []);
});
