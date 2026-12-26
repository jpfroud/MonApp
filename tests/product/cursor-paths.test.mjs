import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCursorPaths, createSenderClock } from '../../server/cursor-paths.mjs';
import { createLivePace, quickRoomLimit } from '../../server/live-pace.mjs';

const wait = delay => new Promise(resolve => { setTimeout(resolve, delay); });

test('l’heure d’une page se traduit dans celle du serveur, sans jamais tomber dans l’avenir', () => {
  const stamp = createSenderClock();
  assert.equal(stamp(100, 5000), 5000);
  // Le second message a traversé plus vite : l’écart le plus court fait foi.
  assert.equal(stamp(142, 5030), 5030);
  assert.equal(stamp(184, 5100), 5072);
  assert.equal(stamp(1e12, 5200), 5200, 'une heure sans rapport repart de zéro');
  for (const at of [undefined, null, '12', NaN, Infinity, {}]) assert.equal(stamp(at, 5300), undefined);
});

test('les places partent dans l’ordre avec leur âge, une fois, et un curseur caché n’en laisse aucune', () => {
  let time = 1000;
  const paths = createCursorPaths({ now: () => time });
  paths.point('t', 'ana', 1.23456, 2, 960);
  paths.point('t', 'ana', 5, 6, 990);
  paths.point('t', 'ana', 7, 8, 980);
  paths.point('t', 'bob', 3, 4, 990);
  paths.gone('t', 'chloé');
  assert.deepEqual(paths.waiting(), ['t']);
  assert.deepEqual(paths.take('t', id => id !== 'bob'), { at: 1000, moves: [['ana', 1.23, 2, 40, 5, 6, 10, 7, 8, 9], ['bob'], ['chloé']] });
  assert.equal(paths.take('t', () => true), undefined);
  for (let index = 0; index < 100; index++) paths.point('t', 'ana', index, 0, time += 1);
  const [[, ...path]] = paths.take('t', () => true).moves;
  assert.equal(path.length, 18);
  assert.equal(path.at(-3), 99, 'un envoi trop pressé garde la dernière place');
  // Après un gel du réseau, tout arrive à la même heure : chaque place garde son rang, aucune dans l’avenir de l’envoi.
  for (let index = 0; index < 6; index++) paths.point('t', 'ana', index, 0, time);
  const burst = paths.take('t', () => true);
  assert.deepEqual(burst.moves, [['ana', 0, 0, 5, 1, 0, 4, 2, 0, 3, 3, 0, 2, 4, 0, 1, 5, 0, 0]]);
  assert.equal(burst.at, time + 5);
});

test('une petite salle reçoit dès l’arrivée, au plus toutes les 40 ms ; une grande garde l’envoi groupé', async () => {
  let people = 3;
  const flushed = [];
  const pace = createLivePace({ size: () => people, flush: (board, kinds) => flushed.push([performance.now(), board, [...kinds]]) });
  pace.soon('t', 'cursors');
  pace.soon('t', 'views');
  assert.equal(pace.awaits('t', 'cursors'), true);
  await wait(15);
  assert.deepEqual(flushed.map(([, ...rest]) => rest), [['t', ['cursors', 'views']]]);
  for (let index = 0; index < 30; index++) { pace.soon('t', 'cursors'); await wait(5); }
  await wait(50);
  for (let index = 1; index < flushed.length; index++) assert.ok(flushed[index][0] - flushed[index - 1][0] >= 38);
  assert.equal(pace.awaits('t', 'cursors'), false);
  people = quickRoomLimit + 1;
  const count = flushed.length;
  pace.soon('t', 'cursors');
  assert.equal(pace.awaits('t', 'cursors'), false);
  await wait(60);
  assert.equal(flushed.length, count);
  pace.close();
});
