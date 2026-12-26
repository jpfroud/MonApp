import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { makeVisitorApp } from '../tests/browser/visitor-app.mjs';

/** Serveur de la séance de charge, seul dans son processus : son processeur et sa mémoire se lisent sans ceux du banc. */
const { dbPath, certificates, httpPort, httpsPort } = JSON.parse(process.argv[2]);
const [key, cert] = ['server.key', 'server.pem'].map(name => readFileSync(`${certificates}/${name}`));
let app;
// Les pages passent par HTTPS, comme l’exigent les liens visiteurs ; les clients de protocole, par le port simple.
const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
tls.on('upgrade', (...upgrade) => app.server.emit('upgrade', ...upgrade));
tls.listen(httpsPort, '127.0.0.1');
await once(tls, 'listening');
const origin = `https://127.0.0.1:${tls.address().port}`;
app = makeVisitorApp(origin, dbPath);
app.server.listen(httpPort, '127.0.0.1');
await once(app.server, 'listening');

const loop = monitorEventLoopDelay({ resolution: 5 });
loop.enable();
let since = { cpu: process.cpuUsage(), at: performance.now() };
const milliseconds = value => Math.round(value / 1e5) / 10;
process.on('message', async message => {
  if (message === 'close') {
    tls.closeAllConnections();
    tls.close();
    await app.close();
    process.disconnect();
    return;
  }
  if (message === 'collect') global.gc?.();
  const now = { cpu: process.cpuUsage(), at: performance.now() };
  const memory = process.memoryUsage();
  process.send({ type: 'stats', id: message.id,
    cpuPercent: Math.round((now.cpu.user + now.cpu.system - since.cpu.user - since.cpu.system) / (now.at - since.at) / 10),
    rssMiB: Math.round(memory.rss / 1024 ** 2), heapMiB: Math.round(memory.heapUsed / 1024 ** 2), externalMiB: Math.round(memory.external / 1024 ** 2),
    loopP50Ms: milliseconds(loop.percentile(50)), loopP99Ms: milliseconds(loop.percentile(99)), loopMaxMs: milliseconds(loop.max) });
  since = now;
  loop.reset();
});
process.send({ type: 'ready', origin, url: `http://127.0.0.1:${app.server.address().port}` });
