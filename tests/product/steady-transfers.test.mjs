/** Places des transferts : une liaison lente garde la sienne, un transfert presque arrêté la rend. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request as send } from 'node:http';
import { connect } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { test } from 'node:test';
import { createBodyBudget, placeWith } from '../../server/embed-answers.mjs';
import { createTransferPlaces, sendSteadily, transferPace } from '../../server/steady-transfers.mjs';

const busy = () => new Error('occupé');
function places(options) {
  let time = 0;
  const take = createTransferPlaces({ account: 1, busy, checkMs: 1, now: () => time, ...options });
  return { take, later: async ms => { time += ms; await pause(5); } };
}

test('8 Mio à 1 Mbit/s passent, même quand toutes les places sont prises et demandées', async t => {
  const { take, later } = places({ total: 2 });
  const cut = [];
  const slow = take('lente');
  slow.cutWith(() => cut.push('lente'));
  t.after(slow);
  // Au rythme d’un tampon de réseau : des paquets, et de longs silences entre eux.
  for (let sent = 0, step = 0; sent < 8 * 1024 * 1024; step++) {
    await later(1_000);
    if (step % 9 === 8) { slow.moved(9 * 122_000); sent += 9 * 122_000; }
    // Le premier paquet n’arrive qu’à neuf secondes.
    if (step > 4 && step % 5 === 0) {
      const other = take(`autre-${step}`);
      assert.throws(() => take(`de-trop-${step}`), /occupé/u);
      other();
    }
  }
  assert.deepEqual(cut, []);
});

test('un envoi muet, puis un envoi au goutte à goutte, rendent leur place', async () => {
  const { take, later } = places({ total: 2 });
  const cut = [];
  take('muet').cutWith(() => cut.push('muet'));
  const drop = take('goutte');
  drop.cutWith(() => cut.push('goutte'));
  assert.throws(() => take('tôt'), /occupé/u, 'une place qui vient d’être prise ne se reprend pas');
  for (let second = 0; second < 6; second++) { drop.moved(1); await later(1_000); }
  const third = take('personne'); // Tout est pris : le plus lent cède.
  assert.equal(cut.length, 1);
  third();
  for (let second = 0; second < transferPace.graceMs / 1000; second++) { drop.moved(1); await later(1_000); }
  assert.deepEqual(cut.sort(), ['goutte', 'muet']);
});

test('un compte et un espace laissent des places aux autres', () => {
  const { take } = places({ total: 4, share: 2 });
  const held = [take('a', 'espace'), take('b', 'espace')];
  assert.throws(() => take('a'), /occupé/u);
  assert.throws(() => take('c', 'espace'), /occupé/u);
  held.push(take('c', 'autre'), take('d'));
  assert.throws(() => take('e'), /occupé/u, 'un transfert sans mesure ne se coupe pas');
  held[0]();
  held[0]();
  held.push(take('a', 'espace'));
  for (const free of held) free();
});

test('un téléchargement que personne ne lit se coupe ; un lecteur ordinaire reçoit tout', async t => {
  const body = Buffer.alloc(24 * 1024 * 1024, 1);
  const pace = { ...transferPace, silentMs: 150 };
  const take = createTransferPlaces({ account: 1, total: 1, busy, pace, checkMs: 20 });
  const server = createServer((request, response) => {
    try { sendSteadily(response, body, take(request.url)); } catch { response.writeHead(429).end(); }
  }).listen(0, '127.0.0.1');
  t.after(() => { server.closeAllConnections(); server.close(); });
  await once(server, 'listening');
  const get = path => new Promise((resolve, reject) => send({ port: server.address().port, path, agent: false }, resolve).on('error', reject).end());
  const mute = await get('/muet');
  mute.on('error', () => {}).pause();
  assert.equal((await get('/autre')).statusCode, 429);
  await pause(400);
  const read = await get('/autre');
  assert.equal(read.statusCode, 200);
  let length = 0;
  for await (const part of read) length += part.length;
  assert.equal(length, body.length);
});

test('une demande enchaînée dont la connexion meurt avant son tour rend sa place', async t => {
  const take = createTransferPlaces({ account: 1, total: 1, busy });
  const second = Promise.withResolvers();
  const server = createServer((request, response) => {
    if (request.url === '/premiere') return; // Jamais finie : la suivante reste en file.
    sendSteadily(response, 'contenu', take('compte'));
    second.resolve();
  }).listen(0, '127.0.0.1');
  t.after(() => { server.closeAllConnections(); server.close(); });
  await once(server, 'listening');
  const link = connect(server.address().port, '127.0.0.1');
  link.write('GET /premiere HTTP/1.1\r\nHost: x\r\n\r\nGET /archive HTTP/1.1\r\nHost: x\r\n\r\n');
  await second.promise;
  assert.throws(() => take('compte'), /occupé/u);
  link.destroy();
  await pause(100);
  take('compte')();
});

test('deux transferts d’un même compte se partagent sa liaison', async () => {
  const { take, later } = places({ account: 2, total: 2 });
  const cut = [];
  const both = ['a', 'b'].map(name => { const place = take('compte'); place.cutWith(() => cut.push(name)); return place; });
  for (let second = 0; second < 120; second++) { for (const place of both) place.moved(57_000); await later(1_000); }
  both[0](); // Le premier finit : l’autre retrouve toute la liaison, sans rien devoir pour le passé.
  const other = take('autre');
  assert.throws(() => take('encore'), /occupé/u, 'aucun des deux n’est trop lent');
  other();
  for (let second = 0; second < 30; second++) { both[1].moved(114_000); await later(1_000); }
  assert.deepEqual(cut, []);
  for (const place of both) place();
});

test('une publication pleine rend la place de ses transferts presque arrêtés, sans toucher ceux des autres', async () => {
  const { take, later } = places({ account: 3, share: 3, total: 10, yields: true });
  const cut = [];
  const start = (who, share) => { const place = take(who, share); place.cutWith(() => cut.push(`${who}/${share}`)); return place; };
  const held = Array.from({ length: 3 }, () => start('tenace', 'suivie'));
  start('voisin', 'autre');
  assert.throws(() => take('lecteur', 'suivie'), /occupé/u, 'une place qui vient d’être prise ne se reprend pas');
  // Assez pour un débit partagé entre ses trois transferts, trop peu pour chacun.
  for (let second = 0; second < 12; second++) { for (const place of held) place.moved(40 * 1024); await later(1_000); }
  start('lecteur', 'suivie');
  assert.deepEqual(cut, ['tenace/suivie']);
});

test('un réseau plein rend lui aussi la place de ses transferts presque arrêtés', async () => {
  const { take, later } = places({ account: 3, share: 10, total: 20, yields: true });
  let cut = 0;
  const held = Array.from({ length: 3 }, () => { const place = take('réseau', 'suivie'); place.cutWith(() => { cut++; }); return place; });
  assert.throws(() => take('réseau', 'autre'), /occupé/u);
  for (let second = 0; second < 6; second++) { for (const place of held) place.moved(1024); await later(1_000); }
  take('réseau', 'autre');
  assert.equal(cut, 1);
});

test('un contenu retenu par une demande en file est rendu quand la connexion meurt', async t => {
  const take = createTransferPlaces({ account: 1, total: 1, busy }), hold = createBodyBudget({ most: 10, busy });
  const second = Promise.withResolvers();
  const server = createServer((request, response) => {
    if (request.url === '/premiere') return;
    const body = Buffer.alloc(10);
    sendSteadily(response, body, placeWith(take('compte'), hold(body)));
    second.resolve();
  }).listen(0, '127.0.0.1');
  t.after(() => { server.closeAllConnections(); server.close(); });
  await once(server, 'listening');
  const link = connect(server.address().port, '127.0.0.1');
  link.write('GET /premiere HTTP/1.1\r\nHost: x\r\n\r\nGET /archive HTTP/1.1\r\nHost: x\r\n\r\n');
  await second.promise;
  assert.throws(() => hold(Buffer.alloc(10)), /occupé/u);
  link.destroy();
  await pause(100);
  hold(Buffer.alloc(10))();
});

test('aucun transfert n’est coupé si l’arrivant est refusé quand même', async () => {
  const { take, later } = places({ account: 1, share: 2, total: 10, yields: true });
  let cut = 0;
  const slow = take('réseau', 'suivie');
  slow.cutWith(() => { cut++; });
  for (let second = 0; second < 6; second++) { slow.moved(1024); await later(1_000); }
  const fresh = take('voisin', 'pleine'), other = take('autre', 'pleine');
  assert.throws(() => take('réseau', 'pleine'), /occupé/u);
  assert.equal(cut, 0);
  fresh(); other();
});
