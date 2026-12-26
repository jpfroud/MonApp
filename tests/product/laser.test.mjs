import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { clearLaserTrails, laserPointLimit, laserTrailLifetime, laserTrailOpacity, pruneLaserTrails, updateLaserTrails } from '../../src/laser-trail.ts';
import { account, connectBoard, designate, request, startServer } from './support.mjs';

async function laserBoard(t) {
  const app = await startServer(':memory:', { secureCookies: false });
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
  });
  const [owner, editor, reader, commenter] = await Promise.all(['Aline', 'Iman', 'Maud', 'Léo'].map(name => account(app.url, name)));
  const send = (path, method = 'GET', body) => request(app.url, path, { cookie: owner.cookie, method, body });
  const created = await send('/api/boards', 'POST', { name: 'Guidage dans l’atelier' });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const path = `/api/boards/${boardId}`;
  const grant = (member, role) => send(`${path}/share`, 'POST', { email: member.email, role });
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer'], [commenter, 'commenter']]) {
    assert.equal((await grant(member, role)).status, 200);
  }
  const animate = (person, facilitator) => designate(app.url, boardId, owner, person, facilitator);
  await animate(editor);
  async function open(member, id = boardId) {
    const live = connectBoard(app.url, id, member.cookie);
    sockets.push(live);
    await live.open;
    await live.next(message => message.type === 'snapshot');
    return live;
  }
  return { owner, editor, reader, commenter, path, animate, grant, send, open };
}

function trace(socket, x) {
  socket.send({ type: 'laser', points: [{ x, y: 23 }, { x: x + 2, y: 29 }] });
}

async function trailAt(socket, x) {
  const packet = await socket.next(message => message.type === 'laser' && message.trails.some(trail => trail.points[0].x === x));
  return packet.trails.find(trail => trail.points[0].x === x);
}

test('laser paths are attributed to the editor, readable in one live board and absent from durable data', { timeout: 15_000 }, async (t) => {
  const { owner, editor, reader, commenter, path, send, open } = await laserBoard(t);
  const secondBoard = await send('/api/boards', 'POST', { name: 'Autre atelier' });
  assert.equal(secondBoard.status, 201);
  const [host, writer, viewer, reviewer, other] = await Promise.all([
    open(owner), open(editor), open(reader), open(commenter), open(owner, secondBoard.data.board.id),
  ]);

  writer.send({ type: 'presence', x: 11, y: 88 });
  const presence = await viewer.next(message => message.type === 'presence' && message.peers.some(peer => peer.userId === editor.id && peer.x === 11));
  const color = presence.peers.find(peer => peer.userId === editor.id).color;
  assert.deepEqual(Object.keys(presence).sort(), ['peers', 'type']);

  trace(viewer, -100);
  trace(reviewer, -200);
  for (const socket of [viewer, reviewer]) {
    assert.equal((await socket.next(message => message.type === 'error')).code, 'forbidden');
  }

  const otherBoardSilence = assert.rejects(other.next(message => message.type.startsWith('laser'), 250), /timed out/);
  const first = [{ x: -200.125, y: 19 }, { x: 17, y: 65 }];
  writer.send({ type: 'laser', points: first, id: 'forged', userId: owner.id, color: '#ffffff' });
  trace(writer, 17);
  for (const socket of [host, viewer, reviewer, writer]) {
    const trail = await trailAt(socket, first[0].x);
    assert.match(trail.id, /^[0-9a-f-]{36}$/u);
    assert.deepEqual(trail, { id: trail.id, userId: editor.id, color, points: first });
    assert.equal((await trailAt(socket, 17)).id, trail.id);
  }
  await otherBoardSilence;

  const late = await open(reader);
  const snapshot = await late.next(message => message.type === 'snapshot');
  assert.equal(snapshot.revision, 0);
  assert.deepEqual(snapshot.objects, []);
  assert.ok(Object.keys(snapshot).every(key => !key.startsWith('laser')));
  const history = await send(`${path}/history`);
  assert.equal(history.status, 200);
  assert.deepEqual(history.data.history, []);
  await assert.rejects(late.next(message => message.type.startsWith('laser'), 150), /timed out/);
  trace(host, 221);
  host.send({ type: 'laser-clear' });
  await assert.rejects(viewer.next(message => message.type === 'laser' && message.trails.some(trail => trail.points[0].x === 221), 150), /timed out/);
  trace(host, 222);
  assert.equal((await trailAt(viewer, 222)).userId, owner.id);
});

test('laser validates size and bounds before broadcasting and quietly bounds busy streams', { timeout: 15_000 }, async (t) => {
  const { owner, reader, open } = await laserBoard(t);
  const [host, viewer] = await Promise.all([open(owner), open(reader)]);
  const errors = [];
  host.socket.on('message', (raw) => {
    const message = JSON.parse(raw);
    if (message.type === 'error') errors.push(message.code);
  });
  const invalidPaths = [[], Array.from({ length: laserPointLimit + 1 }, () => ({ x: 0, y: 0 })), [null], [[2, 5]],
    [{ x: 100_000_000.5, y: 0 }], [{ x: '2', y: 5 }], [{ x: 0 }]];
  for (const points of invalidPaths) host.send({ type: 'laser', points });
  host.send({ type: 'laser', points: [{ x: 6, y: 0 }], padding: 'x'.repeat(2048) });

  const valid = Array.from({ length: laserPointLimit }, (_, index) => ({ x: index + 10, y: -100_000_000 }));
  host.send({ type: 'laser', points: valid });
  const boundary = await trailAt(host, valid[0].x);
  assert.deepEqual(boundary.points, valid);
  assert.deepEqual(errors, Array(invalidPaths.length + 1).fill('invalid_request'));
  for (let index = 0; index < 12; index++) trace(host, 100 + index);
  const burst = await viewer.next(message => message.type === 'laser' && message.trails.some(trail => trail.points[0].x >= 100));
  assert.ok(burst.trails.length <= 2);
  assert.ok(burst.trails.every(trail => trail.id === boundary.id));
});

test('a batch of delayed contiguous pointer fragments preserves the end within the same delivery bound', async t => {
  const { owner, reader, open } = await laserBoard(t);
  const [host, viewer] = await Promise.all([open(owner), open(reader)]);
  const instant = Date.now();
  const clock = t.mock.method(Date, 'now', () => instant);
  const samples = Array.from({ length: 9 }, (_, index) => ({ x: 400 + index * 11, y: 35 + index }));
  let packet;
  try {
    for (let index = 1; index < samples.length; index++) {
      host.send({ type: 'laser', points: [samples[index - 1], samples[index]] });
    }
    packet = await viewer.next(message => message.type === 'laser');
  } finally { clock.mock.restore(); }
  assert.ok(packet.trails.length <= 2);
  const drawn = packet.trails.flatMap((trail, index) => index === 0 ? trail.points : trail.points.slice(1));
  assert.deepEqual(drawn, samples);
});

test('laser clears on explicit exit, role changes and disconnect without affecting another account', { timeout: 15_000 }, async (t) => {
  const { owner, editor, reader, path, animate, grant, open, send } = await laserBoard(t);
  const [host, writer, writerTab, viewer] = await Promise.all([open(owner), open(editor), open(editor), open(reader)]);
  const clear = (socket, id) => socket.next(message => message.type === 'laser-clear' && message.ids.includes(id));

  trace(host, 700);
  const activeHost = await trailAt(viewer, 700);
  trace(writer, 701);
  const first = await trailAt(viewer, 701);
  trace(writerTab, 702);
  writerTab.send({ type: 'laser-clear', id: first.id });
  writerTab.send({ type: 'presence', x: 65, y: 8 });
  await viewer.next(message => message.type === 'presence' && message.peers.some(peer => peer.userId === editor.id && peer.x === 65));
  writer.send({ type: 'laser-clear', id: activeHost.id });
  assert.deepEqual(await clear(viewer, first.id), { type: 'laser-clear', ids: [first.id] });

  trace(writerTab, 703);
  const second = await trailAt(viewer, 703);
  assert.notEqual(second.id, first.id);
  assert.equal(second.userId, editor.id);
  assert.equal((await grant(editor, 'viewer')).status, 200);
  await writerTab.next(message => message.type === 'snapshot' && message.board.role === 'viewer');
  assert.deepEqual(await clear(viewer, second.id), { type: 'laser-clear', ids: [second.id] });
  trace(writerTab, 704);
  await writerTab.next(message => message.type === 'error' && message.code === 'forbidden');

  assert.equal((await grant(editor, 'editor')).status, 200);
  await writer.next(message => message.type === 'snapshot' && message.board.role === 'editor');
  const refused = () => writer.fresh(message => message.type === 'error');
  let refusal = refused();
  trace(writer, 7050);
  assert.equal((await refusal).code, 'forbidden', 'un droit rendu ne rend pas le rôle');
  await animate(editor);
  trace(writer, 7051);
  const withdrawn = await trailAt(viewer, 7051);
  await animate(editor, false);
  assert.deepEqual(await clear(viewer, withdrawn.id), { type: 'laser-clear', ids: [withdrawn.id] }, 'le trait s’efface au retrait du rôle');
  refusal = refused();
  trace(writer, 7052);
  assert.equal((await refusal).code, 'forbidden');
  await animate(editor);
  trace(writer, 705);
  const third = await trailAt(viewer, 705);
  const closed = once(writer.socket, 'close');
  assert.equal((await send(`${path}/share?email=${encodeURIComponent(editor.email)}`, 'DELETE')).status, 200);
  assert.equal((await closed)[0], 1008);
  assert.deepEqual(await clear(viewer, third.id), { type: 'laser-clear', ids: [third.id] });

  trace(host, 706);
  const latestHost = await trailAt(viewer, 706);
  await host.close();
  assert.deepEqual(await clear(viewer, latestHost.id), { type: 'laser-clear', ids: [latestHost.id] });
  await assert.rejects(viewer.next(message => message.type === 'laser' && message.trails.some(trail => [702, 704].includes(trail.points[0].x)), 150), /timed out/);
});

test('laser display appends independent fragments, fades them and clears only matching streams', () => {
  const first = { id: 'stream-a', userId: 'a', color: '#cc00cc', points: [{ x: 1, y: 2 }] };
  const second = { ...first, points: [{ x: 4, y: 7 }] };
  const other = { ...first, id: 'stream-b', userId: 'b' };
  const start = updateLaserTrails([], [first], 100);
  const visible = updateLaserTrails(start, [second, other], 200);
  assert.deepEqual(visible.map(trail => trail.points), [first.points, second.points, other.points]);
  assert.equal(visible[0].expiresAt, 100 + laserTrailLifetime);
  assert.equal(visible[1].expiresAt, 200 + laserTrailLifetime);
  assert.equal(laserTrailOpacity(start[0], 100), 1);
  assert.equal(laserTrailOpacity(start[0], 100 + laserTrailLifetime / 2), 0.5);
  assert.equal(laserTrailOpacity(start[0], 100 + laserTrailLifetime + 5), 0);
  assert.deepEqual(pruneLaserTrails(visible, 100 + laserTrailLifetime), visible.slice(1));
  assert.deepEqual(clearLaserTrails(visible, ['stream-a']), visible.slice(2));
  assert.equal(clearLaserTrails(visible, ['unrelated']), visible);
  assert.equal(start.length, 1);

  const massive = Array.from({ length: 2500 }, (_, index) => ({ ...first, points: [{ x: index, y: 0 }] }));
  const bounded = updateLaserTrails(visible, massive, 300);
  assert.ok(bounded.length < 1000);
  assert.equal(bounded.at(-1).points[0].x, 2499);
  assert.equal(pruneLaserTrails(bounded, 300 + laserTrailLifetime).length, 0);
});

test('l’heure du geste suit le tracé du laser, même quand un morceau arrive en retard', { timeout: 15_000 }, async (t) => {
  const { owner, reader, open } = await laserBoard(t);
  const [host, viewer] = await Promise.all([open(owner), open(reader)]);
  host.send({ type: 'laser', points: [{ x: 1, y: 0 }, { x: 2, y: 0 }], at: 5_000 });
  const first = await trailAt(viewer, 1);
  // Parti 60 ms après le premier, reçu bien plus tard : un réseau irrégulier.
  await delay(250);
  host.send({ type: 'laser', points: [{ x: 2, y: 0 }, { x: 3, y: 0 }], at: 5_060 });
  const gap = (await trailAt(viewer, 2)).at - first.at;
  assert.ok(gap >= 60 && gap < 120, `écart de ${gap} ms`);
  // Une page d’avant n’envoie pas d’heure : le tracé passe sans en inventer une.
  trace(host, 40);
  assert.ok(!Object.hasOwn(await trailAt(viewer, 40), 'at'));
});
