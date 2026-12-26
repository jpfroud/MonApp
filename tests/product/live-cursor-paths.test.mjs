import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { sticky, visitorServer } from '../support/visitor-guests.mjs';

const modern = '&cursorPaths=1&followControls=1';
/** Tous les points reçus pour cette personne, dans l’ordre ; `null` marque un curseur retiré. */
const pathOf = (frames, type, id) => frames.filter(frame => frame.type === type)
  .flatMap(({ at, moves }) => moves.filter(([who]) => who === id).flatMap(([, ...path]) => path.length
    ? Array.from({ length: path.length / 3 }, (_, index) => ({ x: path[index * 3], y: path[index * 3 + 1], at: at - path[index * 3 + 2] })) : [null]));

async function until(live, found) {
  const signal = AbortSignal.timeout(4000);
  for (;;) {
    const value = found(live.frames);
    if (value) return value;
    await once(live.ws, 'message', { signal });
  }
}

async function room(t) {
  const server = await visitorServer(t);
  const owner = await server.account('Lou Atelier');
  const boardId = await server.board(owner, 'Curseurs', [sticky(0, 0)]);
  const link = await server.link(owner, boardId);
  const join = async (name, paths = true) => {
    const guest = await server.guest(link);
    const live = await guest.live();
    live.send({ type: 'visitor-identity', name, animal: 'cat' });
    const self = await live.next(({ type }) => type === 'visitor-self');
    assert.equal(self.paths, 1);
    if (paths) live.send({ type: 'visitor-paths-watch' });
    return { ...live, id: self.id };
  };
  const command = async (path, body) => {
    const response = await server.call(`/api/boards/${boardId}${path}`, { ...owner, method: 'POST', body });
    assert.ok([200, 201].includes(response.status), JSON.stringify(response.data));
  };
  return { server, owner, boardId, join, command, member: (features = modern) => server.member(owner, boardId, features) };
}

test('le chemin d’une main arrive entier, dans l’ordre et à son heure ; une page restée ouverte garde la liste d’avant', async t => {
  const { member, join, owner } = await room(t);
  const [recent, former] = [await member(), await member('')];
  const [ana, bob, old] = [await join('Ana'), await join('Bob'), await join('Zoé', false)];
  await until(former, frames => frames.some(({ type, peers }) => type === 'presence' && peers.length === 4));
  const lou = (await bob.next(({ type, people }) => type === 'visitor-people' && people.length === 4)).people.find(({ name }) => name.startsWith('Lou')).id;
  for (let step = 1; step <= 8; step++) {
    ana.send({ type: 'visitor-cursor', x: step * 10, y: 5, at: 1000 + step * 42 });
    recent.send({ type: 'presence', x: step * 100, y: 7, active: true, at: 9000 + step * 42 });
    await wait(42);
  }
  const { userId } = recent.frames.find(({ type }) => type === 'presence').peers.find(({ name }) => name.startsWith('Lou'));
  assert.ok(owner.cookie && userId);
  for (const [live, type, id, factor] of [[recent, 'cursors', ana.id, 10], [bob, 'visitor-cursor-paths', ana.id, 10], [ana, 'visitor-cursor-paths', lou, 100]]) {
    const path = await until(live, frames => {
      const points = pathOf(frames, type, id);
      return points.at(-1)?.x === factor * 8 && points;
    });
    // Le premier mouvement peut arriver avec la liste, qui dit où tout le monde est.
    const steps = path.map(({ x }) => x / factor);
    assert.deepEqual(steps, steps.map((_, index) => steps[0] + index), 'aucune place perdue ni redite');
    assert.ok(steps[0] <= 2);
    // L’heure est celle du geste, pas celle de l’arrivée. Seul un trajet plus court que tous les précédents la recale.
    const gaps = path.slice(1).map(({ at }, index) => at - path[index].at);
    assert.ok(gaps.every(gap => gap > 0 && gap <= 44), gaps.join(' '));
  }
  // La page d’avant ne reçoit que ce qu’elle connaît, sans champ de plus.
  await until(former, frames => frames.some(({ type, peers }) => type === 'presence' && peers.some(({ x }) => x === 80)));
  assert.ok(former.frames.every(frame => frame.type !== 'cursors' && (frame.type !== 'presence' || !Object.hasOwn(frame, 'at'))));
  await until(old, frames => frames.some(({ type, cursors }) => type === 'visitor-cursors' && cursors.some(([id, x]) => id === ana.id && x === 80)));
  assert.ok(!old.frames.some(({ type }) => type === 'visitor-cursor-paths'));
});

test('une page d’avant anime encore son curseur chez les pages récentes', async t => {
  const { member, join } = await room(t);
  const recent = await member();
  const [ana, bob] = [await join('Ana', false), await join('Bob')];
  // La première place peut arriver avec la liste, qui part à chaque arrivée : les chemins viennent ensuite.
  ana.send({ type: 'visitor-cursor', x: 1, y: 0 });
  await until(bob, frames => frames.some(({ type, cursors }) => type === 'visitor-cursors' && cursors.some(([id]) => id === ana.id)) || pathOf(frames, 'visitor-cursor-paths', ana.id).length);
  await until(recent, frames => frames.some(({ type, peers }) => type === 'presence' && peers.some(({ userId, active }) => userId === ana.id && active)) || pathOf(frames, 'cursors', ana.id).length);
  for (const x of [10, 20, 30]) { ana.send({ type: 'visitor-cursor', x, y: 0 }); await wait(45); }
  for (const [live, type] of [[recent, 'cursors'], [bob, 'visitor-cursor-paths']]) await until(live, frames => pathOf(frames, type, ana.id).at(-1)?.x === 30);
  ana.send({ type: 'visitor-cursor' });
  for (const [live, type] of [[recent, 'cursors'], [bob, 'visitor-cursor-paths']]) await until(live, frames => pathOf(frames, type, ana.id).at(-1) === null);
});

test('un curseur caché ou une manche privée ne laissent partir aucun chemin', async t => {
  const { member, join, command } = await room(t);
  const host = await member();
  const [ana, bob] = [await join('Ana'), await join('Bob')];
  const watchers = [[host, 'cursors'], [bob, 'visitor-cursor-paths']];
  // Le premier mouvement peut arriver avec la liste : le suivant est forcément un chemin.
  ana.send({ type: 'visitor-cursor', x: 10, y: 0, at: 1 });
  await wait(250);
  ana.send({ type: 'visitor-cursor', x: 11, y: 0, at: 251 });
  for (const [live, type] of watchers) await until(live, frames => pathOf(frames, type, ana.id).some(point => point?.x === 11));

  host.send({ type: 'cursor-policy', animatorsOnly: true });
  await until(bob, frames => frames.findLast(({ type }) => type === 'visitor-cursors')?.cursors.length === 0);
  ana.send({ type: 'visitor-cursor', x: 6666.5, y: 6666.5, at: 300 });
  await wait(250);
  host.send({ type: 'cursor-policy', animatorsOnly: false });
  await host.next(({ type, animatorsOnly }) => type === 'cursor-policy' && !animatorsOnly, host.frames.findLastIndex(({ type }) => type === 'cursor-policy'));

  await command('/private-workshop', { action: 'start', anonymous: false, allowOthersToClose: false });
  ana.send({ type: 'visitor-cursor', x: 6666.5, y: 6666.5, at: 700 });
  host.send({ type: 'presence', x: 6666.5, y: 6666.5, active: true, at: 700 });
  await wait(250);
  for (const live of [host, ana, bob]) assert.ok(!JSON.stringify(live.frames).includes('6666.5'));
});

test('une place attendue par l’envoi groupé disparaît si la manche commence avant lui', async t => {
  const { member, join, command } = await room(t);
  const host = await member();
  const [ana, bob] = [await join('Ana'), await join('Bob')];
  const started = command('/private-workshop', { action: 'start', anonymous: false, allowOthersToClose: false });
  for (let step = 0; step < 20; step++) { ana.send({ type: 'visitor-cursor', x: step, y: 0, at: step * 5 }); await wait(5); }
  await started;
  await wait(150);
  const [hostMark, bobMark] = [host.frames.length, bob.frames.length];
  ana.send({ type: 'visitor-cursor', x: 77, y: 0, at: 900 });
  await wait(250);
  for (const frames of [host.frames.slice(hostMark), bob.frames.slice(bobMark)]) assert.ok(!JSON.stringify(frames).includes('77,0'));
});

test('une heure insensée n’arrête pas un membre, et un champ de plus ferme toujours la liaison d’un visiteur', async t => {
  const { member, join } = await room(t);
  const host = await member();
  const [ana, bob] = [await join('Ana'), await join('Bob')];
  for (const at of ['12', null, -1e15, 1e15, {}]) host.send({ type: 'presence', x: 5, y: 5, active: true, at });
  host.send({ type: 'presence', x: 6, y: 5, active: true });
  const { people } = await bob.next(({ type, people }) => type === 'visitor-people' && people.length === 3);
  const lou = people.find(({ name }) => name.startsWith('Lou')).id;
  await until(bob, frames => pathOf(frames, 'visitor-cursor-paths', lou).at(-1)?.x === 6 || frames.findLast(({ type }) => type === 'visitor-cursors')?.cursors.some(([id, x]) => id === lou && x === 6));
  for (const frame of bob.frames.filter(({ type }) => type === 'visitor-cursor-paths')) for (const [, ...path] of frame.moves) assert.ok(path.every(Number.isFinite));
  ana.send({ type: 'visitor-cursor', x: 1, y: 1, at: 1, extra: randomUUID() });
  await once(ana.ws, 'close', { signal: AbortSignal.timeout(4000) });
});
