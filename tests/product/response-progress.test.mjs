// Une réponse que personne ne lit ne reste pas ; une lecture lente, elle, va jusqu’au bout.
import assert from 'node:assert/strict';
import { createServer, get } from 'node:http';
import { connect } from 'node:net';
import { test } from 'node:test';
import { createResponseProgress } from '../../server/response-progress.mjs';

const body = 'x'.repeat(8 * 1024 * 1024);
async function serve(t, options) {
  const progress = createResponseProgress({ owners: request => ({ address: 'une adresse', person: request.headers.cookie }), ...options });
  const server = createServer((request, response) => {
    if (!progress.admits(request)) { response.writeHead(503, { 'Retry-After': '1' }); response.end(); return; }
    progress.follow(request, response);
    response.writeHead(200, { 'Content-Type': 'text/plain' });
    response.end(request.url === '/petite' ? 'ok' : body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address(), sockets = [];
  t.after(() => { for (const socket of sockets) socket.destroy(); server.closeAllConnections(); server.close(); });
  const ask = (path = '/', cookie = 'autre') => new Promise((resolve, reject) => {
    get({ port, path, agent: false, headers: { cookie } }, response => {
      let length = 0;
      response.on('data', chunk => { length += chunk.length; });
      response.on('end', () => resolve([response.statusCode, length]));
      response.on('error', reject);
    }).on('error', reject);
  });
  /** Demande, puis ne lit rien. */
  const ignore = cookie => {
    const socket = connect(port, '127.0.0.1');
    sockets.push(socket);
    socket.pause();
    socket.on('error', () => {});
    socket.write(`GET / HTTP/1.1\r\nHost: a\r\nCookie: ${cookie}\r\n\r\n`);
    return socket;
  };
  return { progress, port, ask, ignore, sockets };
}
const until = async (check, limit = 5000) => { for (const end = Date.now() + limit; !check(); await new Promise(resolve => setTimeout(resolve, 20))) assert.ok(Date.now() < end, 'attente dépassée'); };

test('des réponses jamais lues se ferment et rendent la mémoire, pendant que les autres sont servis', async t => {
  const { progress, ask, ignore } = await serve(t, { idle: 400, room: 64 * 1024 * 1024 });
  for (let index = 0; index < 20; index++) ignore('muet');
  await until(() => progress.waiting() > 8 * 1024 * 1024);
  assert.ok(progress.waiting() <= 64 * 1024 * 1024 * 1.5 + body.length);
  assert.deepEqual(await ask('/', 'muet'), [503, 0], 'la même personne attend');
  assert.deepEqual(await ask('/petite'), [200, 2], 'une autre est servie');
  assert.deepEqual(await ask('/'), [200, body.length]);
  await until(() => progress.waiting() === 0);
  assert.deepEqual(await ask('/', 'muet'), [200, body.length], 'servie de nouveau');
});

test('une lecture lente va jusqu’au bout, plus longue que le délai sans progrès', async t => {
  const { progress, port, sockets } = await serve(t, { idle: 500, room: 64 * 1024 * 1024 });
  const socket = connect(port, '127.0.0.1');
  sockets.push(socket);
  socket.write('GET / HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n');
  const start = Date.now();
  let length = 0;
  socket.on('data', chunk => {
    length += chunk.length;
    socket.pause();
    setTimeout(() => socket.resume(), 15);
  });
  await new Promise((resolve, reject) => { socket.on('close', resolve); socket.on('error', reject); });
  assert.ok(length > body.length, `${length} octets`);
  assert.ok(Date.now() - start > 1000, `${Date.now() - start} ms`);
  await until(() => progress.waiting() === 0);
});

test('cent vingt pages d’une même adresse s’ouvrent ensemble', async t => {
  const { ask, progress } = await serve(t, { room: 256 * 1024 * 1024 });
  const small = body.length;
  // Huit mégaoctets chacune : l’entrée peut en faire patienter, comme une page qui redemande.
  const open = async index => { for (;;) { const [status, length] = await ask('/', `page ${index}`).catch(() => [0, 0]); if (status === 200 && length === small) return; await new Promise(resolve => setTimeout(resolve, 50)); } };
  await Promise.all(Array.from({ length: 120 }, (_, index) => open(index)));
  await until(() => progress.waiting() === 0);
});
