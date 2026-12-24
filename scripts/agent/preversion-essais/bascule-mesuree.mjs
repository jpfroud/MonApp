// Durée d'une mise à jour roulante : deux images sur un même volume, comme les deux pods d'OpenShift.
//   eval "$(scripts/agent/tls-certs.sh)"
//   node scripts/agent/preversion-essais/bascule-mesuree.mjs <image de départ> <image d'arrivée>
// Le relais HTTPS joue le Service : il n'envoie qu'aux conteneurs prêts. Une sonde interroge /api/ready dix fois par
// seconde ; deux personnes écrivent sans arrêt, par la même liaison que la page, et se reconnectent dès qu'elle tombe.
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer as createTlsServer, request as secureRequest } from 'node:https';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import WebSocket from 'ws';

const [from, to] = process.argv.slice(2);
const folder = process.env.MONAPP_OIDC_BROWSER_CERTS;
if (!from || !to || !folder) throw new Error('Usage : bascule-mesuree.mjs <image de départ> <image d’arrivée>, après tls-certs.sh');
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
// Sans bloquer le relais ni la sonde, qui tournent dans ce même processus.
const patient = async (...args) => (await promisify(execFile)('docker', args)).stdout.trim();
const remove = (...args) => { try { docker(...args); } catch { /* Déjà retiré. */ } };
const freePort = () => new Promise((resolve, reject) => {
  const server = createServer().once('error', reject).listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
});
const tag = `canevif-bascule-${randomUUID().slice(0, 8)}`;
const ready = [];
let turn = 0;
const target = () => ready[turn++ % ready.length];

// Pourquoi le relais n'a pas eu de réponse : le code de l'erreur, et si la connexion avait déjà servi à une autre demande.
const faults = [];

const front = createTlsServer({ key: readFileSync(join(folder, 'server.key')), cert: readFileSync(join(folder, 'server.pem')) }, (incoming, outgoing) => {
  const port = target();
  const relay = request({ host: '127.0.0.1', port, method: incoming.method, path: incoming.url, headers: incoming.headers }, answered => {
    outgoing.writeHead(answered.statusCode, answered.headers);
    answered.pipe(outgoing);
  });
  relay.on('error', ({ code }) => {
    faults.push({ at: performance.now(), chemin: incoming.url, code, connexion_reprise: relay.reusedSocket, serveur_retire: !ready.includes(port) });
    if (outgoing.headersSent) outgoing.destroy(); else outgoing.writeHead(502).end();
  });
  incoming.pipe(relay);
});
front.on('upgrade', (incoming, socket, head) => {
  const relay = connect(target(), '127.0.0.1', () => {
    const headers = incoming.rawHeaders.reduce((lines, value, index, all) => index % 2 ? lines : [...lines, `${value}: ${all[index + 1]}`], []);
    relay.write(`${incoming.method} ${incoming.url} HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`);
    relay.write(head);
    relay.pipe(socket).pipe(relay);
  });
  relay.on('error', () => socket.destroy());
  relay.on('close', () => socket.destroy());
  socket.on('error', () => relay.destroy());
});
await new Promise(resolve => front.listen(0, '127.0.0.1', resolve));
const origin = `https://127.0.0.1:${front.address().port}`;
const agent = { rejectUnauthorized: false };

const http = (path, { method = 'GET', cookie, account, body, timeout = 5000 } = {}) => new Promise(resolve => {
  const data = body && JSON.stringify(body);
  const call = secureRequest(origin + path, { ...agent, method, timeout, headers: { Origin: origin, ...(cookie && { Cookie: cookie }), ...(account && { 'X-MonApp-Account': account }), ...(data && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }) } }, response => {
    let text = '';
    response.on('data', chunk => { text += chunk; });
    response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: text.startsWith('{') ? JSON.parse(text) : text }));
  });
  call.on('timeout', () => call.destroy());
  call.on('error', error => resolve({ status: 0, body: error.message }));
  call.end(data);
});

async function start(image, name, rolling = '1') {
  const port = await freePort();
  await patient('run', '--detach', '--name', `${tag}-${name}`, '--network', 'host', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges=true', '--user', '12001:0',
    '--tmpfs', '/tmp:rw,nodev,nosuid,noexec,size=64m,mode=1777', '--mount', `type=volume,source=${tag},target=/var/lib/monapp`,
    ...Object.entries({ HOST: '127.0.0.1', PORT: port, MONAPP_PUBLIC_ORIGIN: origin, MONAPP_SECURE_COOKIES: '1', MONAPP_ROLLING: rolling }).flatMap(([key, value]) => ['--env', `${key}=${value}`]), image);
  for (let tries = 0; tries < 240; tries += 1) {
    const status = await new Promise(resolve => {
      request({ host: '127.0.0.1', port, path: '/api/ready', timeout: 5000, headers: { Host: new URL(origin).host } }, response => { response.resume(); resolve(response.statusCode); }).on('error', () => resolve(0)).end();
    });
    if (status === 200) return port;
    if (await patient('inspect', '--format', '{{.State.Running}}', `${tag}-${name}`) !== 'true') break;
    await delay(250);
  }
  throw new Error(`Serveur muet : ${spawnSync('docker', ['logs', '--tail', '20', `${tag}-${name}`], { encoding: 'utf8' }).stderr}`);
}

// Écrit une fois tous les 200 ms, une modification à la fois ; renvoie la même tant qu'elle n'est pas confirmée.
// Une modification déjà enregistrée avant la coupure est confirmée par « ack », comme pour la page.
function writer(person, id, object) {
  const state = { cuts: [], confirmed: 0, slowest: 0, stopped: false, text: '', refusals: [] };
  let lost = 0;
  let pending = null;
  // Ce qui reste sans réponse, et ce que la liaison a dit depuis : de quoi expliquer une personne arrêtée.
  const heard = [];
  state.waiting = () => pending && { texte: pending.op.patch.text, depuis_ms: Math.round(performance.now() - pending.since), liaison: link?.readyState, entendu: heard.slice(-12) };
  let link;
  const open = () => {
    const socket = new WebSocket(`${origin.replace('https', 'wss')}/api/boards/${id}/live?account=${person.id}&workshopTools=1&workshopShapeTools=1&participantTools=1`, { ...agent, headers: { Cookie: person.cookie, Origin: origin } });
    link = socket;
    let scope;
    const push = () => {
      if (state.stopped && !pending) return socket.close();
      pending ??= { since: performance.now(), op: { id: randomUUID(), kind: 'update', objectId: object.id, patch: { text: `${person.name} ${state.confirmed + 1}` } } };
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'op', draftScope: scope, op: pending.op }));
    };
    socket.on('message', data => {
      const message = JSON.parse(data);
      heard.push(`${message.type}${message.message ? ` ${message.message}` : ''}`);
      if (message.type === 'snapshot') {
        if (lost) { state.cuts.push(Math.round(performance.now() - lost)); lost = 0; }
        scope = message.draftScope;
        return push();
      }
      if (message.type === 'error') state.refusals.push(message.message);
      if (!pending || ![message, ...(message.operations ?? [])].some(item => [item.op?.id, item.operationId, item.opId].includes(pending.op.id))) return;
      state.slowest = Math.max(state.slowest, Math.round(performance.now() - pending.since));
      state.confirmed += 1;
      state.text = pending.op.patch.text;
      pending = null;
      setTimeout(push, 200);
    });
    socket.on('error', error => heard.push(`erreur ${error.message}`));
    socket.on('close', code => {
      heard.push(`fermée ${code}`);
      if (state.stopped && !pending) { state.done = true; return; }
      lost ||= performance.now();
      setTimeout(open, 250);
    });
  };
  open();
  return state;
}

try {
  docker('volume', 'create', tag);
  // Le mode roulant veut une base existante : un premier démarrage classique la crée.
  await start(from, 'avant', '0');
  docker('stop', '--time', '45', `${tag}-avant`);
  docker('rm', `${tag}-avant`);
  ready.push(await start(from, 'avant'));
  const people = [];
  for (const name of ['Camille', 'Noa']) {
    const { headers, body } = await http('/api/auth/register', { method: 'POST', body: { name, email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` } });
    people.push({ name, id: body.user.id, cookie: headers['set-cookie'].map(value => value.split(';')[0]).join('; ') });
  }
  const as = (person, path, more) => http(path, { cookie: person.cookie, account: person.id, ...more });
  const objects = people.map(({ name }, index) => ({ id: randomUUID(), type: 'sticky', text: name, x: index * 300, y: 0, w: 150, h: 150 }));
  const { body: { board } } = await as(people[0], '/api/boards/import', { method: 'POST', body: { name: 'Bascule', objects } });
  const { body: { token } } = await as(people[0], `/api/boards/${board.id}/invite`, { method: 'POST', body: { role: 'editor' } });
  await as(people[1], '/api/invites/redeem', { method: 'POST', body: { token } });
  const present = (await as(people[0], `/api/boards/${board.id}`)).body.objects;
  const writers = people.map((person, index) => writer(person, board.id, present.find(object => object.text === people[index].name)));

  const probes = { total: 0, refused: [], slowest: 0 };
  let probing = true;
  const began = performance.now();
  const running = [];
  const probe = (async () => {
    while (probing) {
      const at = performance.now();
      running.push(http('/api/ready').then(({ status }) => {
        probes.total += 1;
        probes.slowest = Math.max(probes.slowest, Math.round(performance.now() - at));
        if (status !== 200) probes.refused.push({ at: Math.round(at - began), status });
      }));
      await delay(100);
    }
  })();

  await delay(4000);
  const next = await start(to, 'apres');
  ready.push(next);
  await delay(2000);
  ready.shift();
  const stopping = performance.now();
  await patient('stop', '--time', '45', `${tag}-avant`);
  const stopped = Math.round(performance.now() - stopping);
  const exit = docker('inspect', '--format', '{{.State.ExitCode}}', `${tag}-avant`);
  await delay(5000);
  probing = false;
  await probe;
  await Promise.all(running);
  for (const state of writers) state.stopped = true;
  for (let tries = 0; tries < 80 && !writers.every(({ done }) => done); tries += 1) await delay(100);
  const kept = (await as(people[0], `/api/boards/${board.id}`)).body.objects;
  const complete = writers.every(({ text, done, confirmed }) => done && confirmed > 0 && kept.some(object => object.text === text));
  console.log(JSON.stringify({ sonde: probes, relais: faults.map(({ at, ...fault }) => ({ at: Math.round(at - began), arret_a: Math.round(stopping - began), ...fault })), ecriture: writers.map(({ cuts, confirmed, slowest, refusals, text, done, waiting }) => ({ fini: Boolean(done), dernier_texte: text, dernier_garde: kept.some(object => object.text === text), en_attente: waiting(), coupures_ms: cuts, confirmees: confirmed, plus_lente_ms: slowest, refus: refusals })), textes_gardes: complete, arret_ms: stopped, code_arret: exit }, null, 1));
  if (!complete || exit !== '0') process.exitCode = 1;
} finally {
  for (const name of ['avant', 'apres']) remove('rm', '--force', `${tag}-${name}`);
  remove('volume', 'rm', tag);
  front.close();
  front.closeAllConnections();
}
process.exit();
