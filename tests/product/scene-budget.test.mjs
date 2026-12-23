import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createSceneBudget } from '../../server/scene-budget.mjs';

const busy = { status: 429, code: 'rate_limited' };
/** Une demande dont seule la taille annoncée compte. */
const announced = size => ({ headers: size === undefined ? {} : { 'content-length': String(size) }, setTimeout() {} });

test('un compte n’envoie que quelques contenus à la fois, sans gêner les autres comptes', async () => {
  const withinBudget = createSceneBudget({ open: 2 });
  const gates = [Promise.withResolvers(), Promise.withResolvers()];
  const running = gates.map(({ promise }) => withinBudget('anne', announced(10), 100, () => promise));
  await assert.rejects(withinBudget('anne', announced(10), 100, async () => 'de trop'), busy);
  assert.equal(await withinBudget('bob', announced(10), 100, async () => 'ailleurs'), 'ailleurs');
  gates[0].resolve('premier');
  gates[1].reject(new Error('refusé'));
  assert.equal(await running[0], 'premier');
  await assert.rejects(running[1], /refusé/u);
  // Un envoi en échec rend sa place comme les autres.
  assert.equal(await withinBudget('anne', announced(10), 100, async () => 'suivant'), 'suivant');
});

test('le volume envoyé par un compte est borné par minute', async () => {
  let time = 0;
  const withinBudget = createSceneBudget({ now: () => time, bytes: 100, least: 10, window: 60_000 });
  const send = (account, size, maximum = 1000) => withinBudget(account, announced(size), maximum, async () => {});
  await send('anne', 60);
  await assert.rejects(send('anne', 60), busy);
  await send('anne', 30);
  // Une demande minuscule fait aussi travailler le serveur : elle compte pour un minimum.
  await send('anne', 1);
  await assert.rejects(send('anne', 1), busy);
  // Sans taille annoncée, ou au-delà du maximum admis, elle compte pour ce maximum.
  await send('bob', undefined, 40);
  await send('bob', 5000, 40);
  await assert.rejects(send('bob', 30), busy);
  time = 59_999;
  await assert.rejects(send('anne', 1), busy);
  time = 60_000;
  await send('anne', 100);
});

test('une demande légère paie le contenu lourd qu’elle fait relire', async () => {
  const withinBudget = createSceneBudget({ bytes: 100, least: 10 });
  const reread = weight => withinBudget('anne', announced(1), 1000, async charge => { charge(weight); });
  await reread(60);
  await assert.rejects(reread(60), busy);
  // Refusée, elle ne compte que pour son envoi : une plus légère passe encore.
  await reread(5);
  await assert.rejects(reread(0), busy);
});

test('un envoi muet est coupé et rend sa place ; un envoi lent va à son terme', async t => {
  // Assez long pour qu’une machine chargée écrive chaque morceau à temps.
  const silence = 3000;
  const withinBudget = createSceneBudget({ open: 1, silence });
  const server = createServer(async (request, response) => {
    try { response.end(await withinBudget(request.url, request, 1000, async () => String(Buffer.concat(await request.toArray())))); }
    catch (error) { if (!response.destroyed) response.writeHead(error.status).end(); }
  });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  /** Commence un envoi de ce compte ; rendu une fois reçu par le serveur. */
  async function open(account, length) {
    const received = once(server, 'request');
    const socket = connect(server.address().port, '127.0.0.1');
    t.after(() => socket.destroy());
    await once(socket, 'connect');
    socket.write(`POST /${account} HTTP/1.1\r\nHost: recette\r\nConnection: close\r\nContent-Length: ${length}\r\n\r\nx`);
    await received;
    return socket;
  }
  const answerOf = async socket => String(Buffer.concat(await socket.toArray()));
  const slow = await open('bob', 6);
  const mute = await open('anne', 1000);
  assert.match(await answerOf(await open('anne', 1)), /^HTTP\/1\.1 429/u);
  await Promise.all([
    // Plus long que le silence admis, mais jamais muet.
    (async () => {
      for (let part = 0; part < 5; part++) {
        await delay(silence / 4);
        slow.write('x');
      }
      assert.match(await answerOf(slow), /^HTTP\/1\.1 200[^]*xxxxxx$/u);
    })(),
    (async () => {
      assert.equal(await answerOf(mute), '');
      assert.match(await answerOf(await open('anne', 1)), /^HTTP\/1\.1 200[^]*x$/u);
    })(),
  ]);
});
