import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { Agent, get } from 'node:http';
import { connect } from 'node:net';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createMonAppServer } from '../../server/index.mjs';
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

test('before a handover, answers still succeed but give their connection back', { timeout: 10_000 }, async t => {
  const db = await temporaryDatabase();
  const app = createMonAppServer({ dbPath: db.path });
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
  const parted = app.part();
  assert.deepEqual(await ask(), [200, 'close', true], 'the idle connection serves once more, then ends');
  await parted;
  await app.drain();
  assert.deepEqual((await ask()).slice(0, 2), [503, 'close']);
  app.resume();
  assert.deepEqual((await ask()).slice(0, 2), [200, 'keep-alive'], 'a cancelled handover keeps connections again');
});

test('SIGTERM ends the process cleanly while silent and half-sent connections stay open',
  { skip: process.platform === 'win32', timeout: 20_000 }, async t => {
  const db = await temporaryDatabase();
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../server/index.mjs', import.meta.url))], {
    env: { PATH: process.env.PATH, MONAPP_DB: db.path, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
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
