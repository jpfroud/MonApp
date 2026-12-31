import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { Agent, get, request as send } from 'node:http';
import { connect } from 'node:net';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createCanevifServer } from '../../server/index.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function open(port, text) {
  const socket = connect(port, '127.0.0.1');
  socket.on('error', () => {});
  await once(socket, 'connect');
  if (text) socket.write(text);
  return socket;
}

test('an idle connection outlives the OpenShift router, and neither it nor a WebSocket delays the stop', { timeout: 10_000 }, async t => {
  const db = await temporaryDatabase();
  const server = await startServer(db.path);
  t.after(async () => { await server.close(); await db.close(); });
  const owner = await account(server.url, 'Relais');
  const { data } = await request(server.url, '/api/boards', { method: 'POST', cookie: owner.cookie, body: { name: 'Connexions' } });
  const live = connectBoard(server.url, data.board.id, owner.cookie);
  await live.open;
  const idle = await open(new URL(server.url).port, 'GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n');
  const [answer] = await once(idle, 'data');
  // The router keeps an idle connection for 300 s, plus its 5 s inspection delay.
  const seconds = Number(/\r\nKeep-Alive: timeout=(\d+)\r\n/.exec(String(answer))?.[1]);
  assert.ok(seconds > 305, `Keep-Alive: timeout=${seconds}`);
  const closed = Promise.all([once(idle, 'close'), once(live.socket, 'close')]);
  await server.close();
  await closed;
});

test('a stopping service answers 503 and gives its connection back', { timeout: 10_000 }, async t => {
  const db = await temporaryDatabase();
  const app = createCanevifServer({ dbPath: db.path });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  t.after(async () => { agent.destroy(); await app.close(); await db.close(); });
  const ask = async () => {
    const asked = get({ agent, port: app.server.address().port, path: '/api/health' });
    const [answer] = await once(asked, 'response');
    await once(answer.resume(), 'end');
    return [answer.statusCode, answer.headers.connection, asked.reusedSocket];
  };
  assert.deepEqual(await ask(), [200, 'keep-alive', false]);
  await app.drain();
  assert.deepEqual((await ask()).slice(0, 2), [503, 'close']);
});

test('SIGTERM ends the process cleanly while silent and half-sent connections stay open',
  { skip: process.platform === 'win32', timeout: 20_000 }, async t => {
  const db = await temporaryDatabase();
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../server/index.mjs', import.meta.url))], {
    env: { PATH: process.env.PATH, CANEVIF_DB: db.path, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exit = once(child, 'exit');
  t.after(async () => { child.kill('SIGKILL'); await exit; await db.close(); });
  const [line] = await once(child.stdout, 'data');
  const port = Number(/:(\d+)\s*$/.exec(String(line))[1]);
  await open(port);
  await open(port, 'GET /api/health HTTP/1.1\r\nHo');
  // Connections are accepted in order: once this one is answered, the server holds the two others.
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/health`)).status, 200);
  child.kill('SIGTERM');
  assert.deepEqual(await exit, [0, null]);
});

test('told to linger, a stopped process refuses new connections at once until it leaves, and never leaves one unanswered',
  { skip: process.platform === 'win32', timeout: 20_000 }, async t => {
  const db = await temporaryDatabase();
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../server/index.mjs', import.meta.url))], {
    env: { PATH: process.env.PATH, CANEVIF_DB: db.path, PORT: '0', CANEVIF_DEPARTURE_MS: '3000' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let left = false;
  const exit = once(child, 'exit').finally(() => { left = true; });
  t.after(async () => { child.kill('SIGKILL'); await exit; await db.close(); });
  const [line] = await once(child.stdout, 'data');
  const port = Number(/:(\d+)\s*$/.exec(String(line))[1]);
  child.kill('SIGTERM');
  const asked = performance.now();
  let refused = 0, told = false;
  while (performance.now() - asked < 2500) {
    const answer = await fetch(`http://127.0.0.1:${port}/api/ready`, { signal: AbortSignal.timeout(1000) }).then(({ status }) => status, ({ cause, name }) => cause?.code ?? name);
    // Le signal met un instant à arriver sur une machine chargée : d’ici là, le service sert encore. Une fois refusé, plus rien ne passe.
    told ||= answer !== 200 || performance.now() - asked > 1000;
    assert.ok(!told || [503, 'ECONNREFUSED', 'ECONNRESET', 'UND_ERR_SOCKET'].includes(answer), String(answer));
    refused += answer === 'ECONNREFUSED';
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(refused > 5 && !left, `${refused} refus`);
  assert.deepEqual(await exit, [0, null]);
});

test('pendant l’arrêt, une page qui se reconnecte puis coupe net ne fait tomber ni le service ni les demandes en cours', { timeout: 20_000 }, async t => {
  const db = await temporaryDatabase();
  const app = createCanevifServer({ dbPath: db.path });
  await app.desksReady;
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const port = app.server.address().port;
  t.after(async () => { await app.close(); await db.close(); });
  let crashed;
  const crash = error => { crashed = error; };
  process.once('uncaughtException', crash);
  t.after(() => process.removeListener('uncaughtException', crash));
  // Une demande à moitié envoyée retient l’arrêt ; son corps n’arrive qu’après.
  const slow = send({ port, method: 'POST', path: '/api/auth/login', headers: { 'Content-Type': 'application/json', 'Content-Length': 2 } });
  slow.flushHeaders();
  const answered = once(slow, 'response');
  await wait(100);
  const stopped = app.stop();
  const hello = 'GET /api/boards/x/live HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n';
  for (let turn = 0; turn < 20; turn++) { const socket = await open(port, hello); socket.on('error', () => {}); socket.resetAndDestroy(); }
  const kept = connect({ port, host: '127.0.0.1', allowHalfOpen: true }); // Ne ferme jamais de son côté.
  t.after(() => kept.destroy());
  kept.write(hello);
  const [refusal] = await once(kept, 'data');
  assert.match(String(refusal), /^HTTP\/1\.1 503 /u);
  slow.end('{}');
  const [answer] = await answered;
  assert.equal(answer.statusCode, 400);
  answer.resume();
  await stopped;
  assert.equal(crashed, undefined);
});

test('à plusieurs pods, une demande tardive sur une connexion encore ouverte est servie, et un direct est renvoyé ailleurs', { timeout: 20_000 }, async t => {
  const db = await temporaryDatabase();
  const app = createCanevifServer({ dbPath: db.path });
  await app.desksReady;
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const port = app.server.address().port;
  t.after(async () => { await app.close(); await db.close(); });
  const slow = send({ port, method: 'POST', path: '/api/auth/login', headers: { 'Content-Type': 'application/json', 'Content-Length': 2 } });
  slow.flushHeaders();
  const answered = once(slow, 'response');
  const late = await open(port, 'GET /api/health HTTP/1.1\r\nHost: x\r\n');
  await wait(100);
  const stopped = app.stop({ severalPods: true });
  const live = await open(port, 'GET /api/boards/x/live HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
  assert.match(String((await once(live, 'data'))[0]), /^HTTP\/1\.1 503 /u);
  await wait(1300); // Le dernier tour est passé : le service attend la demande lente.
  late.write('\r\n');
  assert.match(String((await once(late, 'data'))[0]), /^HTTP\/1\.1 200 [^]*\r\nConnection: close\r\n/u);
  slow.end('{}');
  (await answered)[0].resume();
  await stopped;
});
