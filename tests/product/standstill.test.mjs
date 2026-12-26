import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createStandstill } from '../../server/standstill.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

test('un arrêt du serveur rend à chacun le débit de sa durée, une seule fois et pour peu de temps', () => {
  let time = 0;
  const standstill = createStandstill(120, () => time);
  const taken = account => { let count = 0; while (standstill.forgives(account)) count++; return count; };
  const early = standstill.account();
  for (; time < 1000; time += 100) standstill.beat();
  assert.equal(taken(early), 0, 'un serveur à l’heure ne pardonne rien');
  // Trois secondes d’arrêt, vues avant même le premier battement.
  time += 3000;
  assert.equal(taken(early), 372, 'arrêt compté depuis le dernier battement, à 120 par seconde');
  standstill.beat();
  assert.equal(taken(early), 0, 'le même arrêt ne compte qu’une fois');
  assert.equal(taken(standstill.account()), 0, 'une liaison ouverte après l’arrêt n’en profite pas');
  const waiting = standstill.account();
  time += 2000;
  assert.equal(standstill.forgives(waiting), true);
  const quiet = { seen: waiting.seen - 2000, credit: 0 };
  for (let step = 0; step < 101; step++) { standstill.beat(); time += 100; }
  assert.equal(taken(waiting), 0, 'ce qui n’a pas servi s’oublie');
  assert.equal(taken(quiet), 0, 'même pour une liaison restée silencieuse depuis');
  const late = standstill.account();
  assert.equal(taken(late), 0);
  // De petits arrêts espacés ne s’additionnent pas pour une liaison silencieuse.
  const silent = standstill.account();
  for (let stop = 0; stop < 5; stop++) {
    time += 3000;
    for (let step = 0; step < 110; step++) { standstill.beat(); time += 100; }
  }
  time += 2000;
  assert.ok(taken(silent) <= 252, 'seul le dernier arrêt compte');
  standstill.beat();
  for (let step = 0; step < 110; step++) { time += 100; standstill.beat(); }
  time += 3_600_000;
  assert.equal(taken(late), 7200, 'une heure d’arrêt n’ouvre pas la porte à un flot sans fin');
});

test('une page active garde sa liaison après un arrêt du serveur ; un flot sans arrêt la perd toujours', { timeout: 40_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
    await database.close();
  });
  const owner = await account(app.url, 'Lou');
  const { data: { board: { id } } } = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', headers: { 'X-Canevif-Account': owner.id },
    body: { name: 'Serveur calé', objects: [{ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: '' }] } });
  const open = async () => {
    const live = connectBoard(app.url, id, owner.cookie, [['account', owner.id]]);
    sockets.push(live);
    await live.open;
    await live.next(({ type }) => type === 'snapshot');
    live.closed = new Promise(resolve => { live.socket.once('close', code => resolve(code)); });
    return live;
  };
  const active = await open();
  const flood = await open();
  const presence = index => ({ type: 'presence', x: index, y: 0, active: true, at: index });
  // Le serveur de l’essai vit dans ce fil : rien ne se lit tant que la boucle le tient.
  await new Promise(resolve => { setTimeout(resolve, 1100); });
  for (let index = 0; index < 300; index++) active.send(presence(index));
  for (const until = performance.now() + 3000; performance.now() < until;);
  assert.equal(await Promise.race([active.closed, new Promise(resolve => { setTimeout(resolve, 1500, 'ouverte'); })]), 'ouverte');
  await new Promise(resolve => { setTimeout(resolve, 10_500); });
  for (let index = 0; index < 300; index++) flood.send(presence(index));
  assert.equal(await flood.closed, 1008);
});
