// Une réponse que personne ne lit ne reste pas ; une lecture lente, elle, va jusqu’au bout.
import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, get } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream';
import { test } from 'node:test';
import { createResponseProgress } from '../../server/response-progress.mjs';

const body = 'x'.repeat(8 * 1024 * 1024);
const shared = Buffer.alloc(8 * 1024 * 1024, 'x');
async function serve(t, options) {
  const folder = await mkdtemp(join(tmpdir(), 'canevif-reponses-')), file = join(folder, 'gros');
  await writeFile(file, body);
  t.after(() => rm(folder, { recursive: true, force: true }));
  const progress = createResponseProgress({ owner: request => request.headers.cookie, ...options });
  let served = 0;
  const server = createServer(async (request, response) => {
    if (!progress.admits(request)) { response.writeHead(503, { 'Retry-After': '1' }); response.end(); return; }
    if (!progress.follow(request, response)) return;
    served++;
    if (request.url === '/tard') await new Promise(resolve => setTimeout(resolve, 150));
    if (request.url === '/fichier') return pipeline(createReadStream(file), response, () => {});
    response.writeHead(200, { 'Content-Type': 'text/plain' });
    response.end(request.url === '/petite' ? 'ok' : request.url === '/partage' ? shared : body);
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
  const ignore = (cookie, path = '/', times = 1) => {
    const socket = connect(port, '127.0.0.1');
    sockets.push(socket);
    socket.pause();
    socket.on('error', () => {});
    socket.write(`GET ${path} HTTP/1.1\r\nHost: a\r\nCookie: ${cookie}\r\n\r\n`.repeat(times));
    return socket;
  };
  return { progress, port, ask, ignore, sockets, served: () => served };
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

test('une page partie avant sa réponse ne garde aucune place', async t => {
  const { progress, ignore } = await serve(t, { idle: 400, room: 64 * 1024 * 1024 });
  for (let index = 0; index < 30; index++) { const socket = ignore('pressé', '/tard'); setTimeout(() => socket.destroy(), 40); }
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.equal(progress.waiting(), 0);
  await until(() => progress.open() === 0);
});

test('fichiers jamais lus et demandes enchaînées : la connexion se ferme', async t => {
  const { progress, ask, ignore } = await serve(t, { idle: 400, room: 64 * 1024 * 1024 });
  const [one, many] = [ignore('fichier', '/fichier'), ignore('enchaîne', '/fichier', 500)];
  await until(() => progress.open() > 0);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.ok(progress.open() <= 9, `${progress.open()} réponses`);
  await until(() => progress.open() === 0);
  for (const socket of [one, many]) { socket.resume(); await until(() => socket.closed); }
  assert.deepEqual(await ask('/fichier'), [200, body.length]);
});

test('une session qui change de témoin ne ferme pas le service : la réponse la plus lente laisse sa place', async t => {
  const { progress, ask, ignore } = await serve(t, { idle: 60_000, settled: 200, room: 64 * 1024 * 1024 });
  for (let index = 0; index < 20; index++) ignore(`témoin ${index}`);
  await until(() => progress.waiting() > 56 * 1024 * 1024);
  await new Promise(resolve => setTimeout(resolve, 300));
  for (let index = 0; index < 5; index++) assert.deepEqual(await ask('/', `personne ${index}`), [200, body.length]);
  assert.ok(progress.waiting() <= 64 * 1024 * 1024 + body.length);
});

test('de grosses réponses enchaînées sur une connexion coupée rendent toute leur place', async t => {
  const { progress, ignore, served } = await serve(t, { idle: 60_000, room: 1024 * 1024 * 1024 });
  const socket = ignore('enchaîne', '/', 8);
  await until(() => served() === 8 && progress.waiting() >= 8 * body.length);
  socket.destroy();
  await until(() => progress.waiting() === 0 && progress.open() === 0);
});

test('au-delà de la limite, les demandes déjà reçues ne sont pas servies', async t => {
  const { progress, ignore, served } = await serve(t, { idle: 60_000 });
  ignore('enchaîne', '/petite', 5);
  await until(() => served() === 5);
  ignore('enchaîne', '/tard', 500);
  await until(() => progress.open() === 0);
  assert.ok(served() <= 13, `${served()} demandes servies`);
});

test('une réponse qui laisse sa place ferme sa connexion, et sa file avec elle', async t => {
  const { progress, ask, ignore, served } = await serve(t, { idle: 60_000, settled: 200, room: 64 * 1024 * 1024 });
  const sockets = Array.from({ length: 4 }, (_, index) => ignore(`témoin ${index}`, '/', 2));
  await until(() => served() === 8);
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(await ask('/', 'personne'), [200, body.length]);
  await until(() => progress.waiting() <= 64 * 1024 * 1024);
  for (const socket of sockets) socket.resume();
  await until(() => sockets.some(socket => socket.closed));
});

test('des lectures lentes et régulières gardent leur place devant une réponse arrêtée', async t => {
  const { progress, ask, ignore, port, sockets } = await serve(t, { idle: 60_000, settled: 400, room: 40 * 1024 * 1024 });
  const read = index => new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1');
    let length = 0;
    sockets.push(socket);
    socket.on('data', chunk => { length += chunk.length; socket.pause(); setTimeout(() => socket.resume(), 12); });
    socket.on('close', () => resolve(length));
    socket.on('error', reject);
    socket.write(`GET / HTTP/1.1\r\nHost: a\r\nCookie: lent ${index}\r\nConnection: close\r\n\r\n`);
  });
  const slow = [0, 1, 2].map(read);
  ignore('muet');
  ignore('muet 2');
  await new Promise(resolve => setTimeout(resolve, 700));
  assert.deepEqual(await ask('/', 'arrive'), [200, body.length]);
  for (const length of await Promise.all(slow)) assert.ok(length > body.length, `${length} octets`);
  await until(() => progress.waiting() === 0, 3000).catch(() => assert.ok(progress.waiting() <= 2 * body.length));
});

test('un contenu partagé n’occupe la mémoire qu’une fois : ses lecteurs lents ne ferment pas le service aux autres', async t => {
  const { progress, ask, ignore } = await serve(t, { room: 24 * 1024 * 1024 });
  for (let index = 0; index < 20; index++) ignore('', '/partage');
  await until(() => progress.open() === 20);
  assert.equal(progress.waiting(), shared.length);
  assert.deepEqual(await ask('/', 'membre'), [200, body.length]);
});

test('un contenu partagé dont un lecteur avance ne fait couper aucun des autres', async t => {
  const { progress, ask, ignore, port, sockets } = await serve(t, { room: 12 * 1024 * 1024, settled: 100 });
  for (let index = 0; index < 2; index++) ignore('', '/partage');
  const steady = connect(port, '127.0.0.1');
  sockets.push(steady);
  steady.on('error', () => {});
  steady.write('GET /partage HTTP/1.1\r\nHost: a\r\n\r\n');
  steady.pause();
  await until(() => progress.open() === 3);
  const reading = setInterval(() => steady.read(256 * 1024), 20);
  t.after(() => clearInterval(reading));
  await new Promise(resolve => setTimeout(resolve, 200));
  await ask('/', 'membre');
  // Compté au serveur : une page qui ne lit rien n’apprend pas que sa connexion est fermée.
  assert.ok(progress.open() >= 2, `${progress.open()} lecteurs gardés`);
});
