import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import WebSocket from 'ws';

const run = promisify(execFile);
const dockerBinary = process.platform === 'win32' ? 'docker.exe' : 'docker';
const [image, ...extra] = process.argv.slice(2);
assert.ok(extra.length === 0 && /^[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,254}$/u.test(image ?? ''),
  'Usage : node scripts/check-container.mjs <image Docker locale>');

const token = randomUUID();
const namespace = 'canevif-smoke-' + token;
const labelKey = 'com.canevif.qa.run';
const label = labelKey + '=' + token;
const publicOrigin = new URL('https://canevif.example.test');
const dataPath = '/var/lib/canevif';
/** La base et ses clés viennent de compose.yaml, lancé sous le nom de cette recette ; Canevif, lui, démarre d’ici sous plusieurs comptes. */
const databaseAddress = 'postgres://canevif@postgres:5432/canevif?passwordFile=/run/canevif/service-password&ca=/run/canevif/ca.crt&files=' + dataPath;
const tmpfs = '/tmp:rw,nodev,nosuid,noexec,size=64m,mode=1777';
const users = [12001, 12002, 12003];
const resources = [];
const interruption = new AbortController();
let dockerEnvironment = process.env;
function interrupt() { interruption.abort(new Error('Recette conteneur interrompue.')); }
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);

async function docker(args, { timeout = 25_000, cleanup = false, missing = false } = {}) {
  const signal = cleanup ? undefined : interruption.signal;
  signal?.throwIfAborted();
  try {
    const { stdout } = await run(dockerBinary, args, {
      timeout, signal, env: dockerEnvironment, windowsHide: true, maxBuffer: 2 * 1024 * 1024,
    });
    return stdout.trim();
  } catch (error) {
    const detail = String(error.stderr ?? '').trim();
    if (missing && error.code === 1 && /no such (?:container|volume|object)/iu.test(detail)) return null;
    if (signal?.aborted) throw signal.reason;
    const operation = args.slice(0, 2).join(' ');
    const hint = /cannot connect|error during connect|docker daemon is not running/iu.test(detail) ? ' Daemon Docker inaccessible.' : '';
    throw new Error('Docker ' + operation + ' a échoué (' + (error.code ?? 'délai') + ').' + hint);
  }
}

async function pinLocalEngine() {
  const context = await docker(['context', 'show']);
  assert.match(context, /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u, 'Contexte Docker inattendu.');
  const endpoint = !process.env.DOCKER_CONTEXT && process.env.DOCKER_HOST
    ? process.env.DOCKER_HOST
    : await docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}', context]);
  assert.ok(/^unix:\/\/\/[^?#\r\n]+$/u.test(endpoint) || /^npipe:\/\/\/\/\.\/pipe\/[a-z0-9._-]+$/iu.test(endpoint),
    'La recette exige un daemon Docker local accessible par socket Unix ou canal nommé Windows.');
  dockerEnvironment = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !['DOCKER_CONTEXT', 'DOCKER_HOST'].includes(key.toUpperCase()))),
    DOCKER_HOST: endpoint,
  };
}

function own(kind, suffix) {
  const name = namespace + '-' + suffix;
  resources.push({ kind, name });
  return name;
}

async function inspect(kind, name, options) {
  const result = await docker([kind, 'inspect', '--format', '{{json .}}', name], options);
  return result === null ? null : JSON.parse(result);
}

async function compose(...args) {
  return docker(['compose', '--project-name', namespace, '--file', 'compose.yaml', ...args], { timeout: 180_000, cleanup: args[0] === 'down' });
}

async function cleanupResources() {
  const failures = [];
  for (const { kind, name } of resources.toReversed()) {
    try {
      const options = { cleanup: true, missing: true };
      const info = await inspect(kind, name, options);
      if (info === null) continue;
      const owner = (kind === 'container' ? info.Config?.Labels : info.Labels)?.[labelKey];
      if (owner !== token) throw new Error('Ressource non créée par cette recette : ' + name);
      const target = kind === 'container' ? info.Id : name;
      const flags = kind === 'container' ? ['--force'] : [];
      await docker([kind, 'rm', ...flags, target], options);
    } catch (error) { failures.push(error); }
  }
  await compose('down', '--volumes', '--timeout', '10').catch(error => failures.push(error));
  if (failures.length) throw new AggregateError(failures, 'Nettoyage incomplet des ressources de recette ' + namespace);
}

async function volume(suffix) {
  const name = own('volume', suffix);
  assert.equal(await docker(['volume', 'create', '--driver', 'local', '--label', label, name]), name);
  return name;
}

function sandbox(name, uid) {
  return ['--name', name, '--label', label, '--pull=never', '--user', uid + ':0', '--read-only',
    '--cap-drop=ALL', '--security-opt=no-new-privileges=true', '--tmpfs', tmpfs];
}

function mount(name, destination, readonly = false) {
  return 'type=volume,source=' + name + ',target=' + destination + (readonly ? ',readonly' : '');
}

function http(port, path, { method = 'GET', body, cookie, host = publicOrigin.host, origin = publicOrigin.origin } = {}) {
  const headers = { Host: host, Origin: origin };
  if (cookie) headers.Cookie = cookie;
  const content = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  if (content) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = content.length;
  }
  return new Promise((resolve, reject) => {
    const signal = AbortSignal.any([interruption.signal, AbortSignal.timeout(5_000)]);
    const client = request({ hostname: '127.0.0.1', port, path, method, headers, signal, agent: false }, response => {
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 512 * 1024) response.destroy(new Error('Réponse de recette trop volumineuse.'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve({
        status: response.statusCode, headers: response.headers, text: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    client.on('error', reject);
    client.end(content);
  });
}

async function ready({ name, port }) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    interruption.signal.throwIfAborted();
    const reply = await http(port, '/api/health').catch(() => null);
    if (reply?.status === 200) {
      assert.deepEqual(JSON.parse(reply.text), { ok: true });
      return;
    }
    if (reply) throw new Error('Sonde de santé refusée par ' + name + ' (HTTP ' + reply.status + ').');
    await delay(250, undefined, { signal: interruption.signal });
  }
  const info = await inspect('container', name);
  throw new Error('Le conteneur ' + name + ' ne répond pas. État : ' + info.State.Status + ', sortie : ' + info.State.ExitCode + '.');
}

// This program executes inside the owned Linux container, under its configured user.
async function runtimeProbe() {
  const fs = await import('node:fs');
  const init = fs.readFileSync('/proc/1/status', 'utf8');
  const processField = (key, pattern) => Number(new RegExp('^' + key + ':\\s+' + pattern, 'mu').exec(init)?.[1]);
  const fields = fs.readFileSync('/proc/self/mountinfo', 'utf8').trim().split('\n').map(line => line.split(' '));
  const root = fields.find(row => row[4] === '/');
  const temporary = fields.find(row => row[4] === '/tmp');
  const permissions = temporary?.[5].split(',') ?? [];
  const marker = '/tmp/canevif-smoke-probe';
  fs.writeFileSync(marker, 'owned probe', { flag: 'wx' });
  fs.unlinkSync(marker);
  console.log(JSON.stringify({
    uid: processField('Uid', '\\d+\\s+(\\d+)'), gid: processField('Gid', '\\d+\\s+(\\d+)'),
    noCapabilities: /^CapEff:\s+0+$/mu.test(init),
    noNewPrivileges: /^NoNewPrivs:\s+1$/mu.test(init),
    readOnlyRoot: root?.[5].split(',').includes('ro') === true,
    temporaryWritable: temporary?.[temporary.indexOf('-') + 1] === 'tmpfs'
      && ['rw', 'nosuid', 'nodev', 'noexec'].every(option => permissions.includes(option)),
  }));
}

async function start(imageId, data, networks, suffix, uid) {
  const name = own('container', suffix);
  const id = await docker(['container', 'run', '--detach', ...sandbox(name, uid),
    '--publish', '127.0.0.1::4173', '--mount', mount(data, dataPath),
    '--mount', mount(namespace + '_canevif-cles', '/run/canevif', true), ...networks.flatMap(name => ['--network', name]),
    '--env', 'CANEVIF_DB=' + databaseAddress, '--env', 'CANEVIF_PUBLIC_ORIGIN=' + publicOrigin.origin, imageId], { timeout: 60_000 });
  assert.match(id, /^[a-f0-9]{64}$/u, 'Identifiant de conteneur inattendu.');
  const info = await inspect('container', id);
  assert.equal(info.Config.Labels?.[labelKey], token);
  assert.equal(info.Image, imageId);
  assert.equal(info.Config.User, uid + ':0');
  assert.equal(info.HostConfig.Privileged, false);
  assert.equal(info.HostConfig.ReadonlyRootfs, true);
  assert.ok(info.Mounts.some(item => item.Type === 'volume' && item.Destination === dataPath && item.Name === data && item.RW));
  const bindings = info.NetworkSettings.Ports?.['4173/tcp'] ?? [];
  assert.equal(bindings.length, 1);
  assert.equal(bindings[0].HostIp, '127.0.0.1');
  const port = Number(bindings[0].HostPort);
  assert.ok(Number.isInteger(port) && port >= 1 && port <= 65535);
  const service = { name, id, port };
  await ready(service);
  await docker(['container', 'exec', id, 'node', 'scripts/container-healthcheck.mjs']);
  // CVE-2026-146838 : aucun module de conversion de la glibc ne doit rester, où qu’il soit.
  assert.equal(await docker(['container', 'exec', id, 'node', '-e',
    `const fs = require('node:fs'), found = [];
    const visit = folder => { let list = []; try { list = fs.readdirSync(folder, { withFileTypes: true }); } catch (error) { if (error.code !== 'EACCES') throw error; }
      for (const entry of list) { if (/gconv|^CP125\\d\\.so/i.test(entry.name)) found.push(folder + '/' + entry.name); else if (entry.isDirectory()) visit(folder + '/' + entry.name); } };
    for (const folder of ['/usr', '/lib', '/lib64', '/etc']) visit(folder);
    console.log(found.length)`]), '0', 'Un module de conversion de la glibc est resté dans l’image.');
  assert.deepEqual(JSON.parse(await docker(['container', 'exec', id, 'node', '--input-type=module', '-e',
    'await (' + runtimeProbe.toString() + ')()'])), {
    uid, gid: 0, noCapabilities: true, noNewPrivileges: true, readOnlyRoot: true, temporaryWritable: true,
  });
  return service;
}

async function stop(service) {
  await docker(['container', 'stop', '--time', '10', service.id]);
  assert.equal((await inspect('container', service.id)).State.ExitCode, 0, 'Le serveur doit s’arrêter proprement.');
}

async function edit(service, boardPath, cookie, operation, revision) {
  const socket = new WebSocket('ws://127.0.0.1:' + service.port + boardPath + '/live', {
    headers: { Host: publicOrigin.host, Cookie: cookie }, origin: publicOrigin.origin, agent: false,
    maxPayload: 512 * 1024, handshakeTimeout: 5_000, perMessageDeflate: false,
  });
  let timer;
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Écriture WebSocket sans confirmation.')), 8_000);
      socket.once('error', reject);
      socket.once('close', code => reject(new Error('WebSocket fermé avant confirmation (' + code + ').')));
      socket.on('message', raw => {
        try {
          const message = JSON.parse(raw.toString());
          if (message.type === 'snapshot') {
            assert.equal(message.revision, revision - 1);
            socket.send(JSON.stringify({ type: 'op', op: operation }));
          } else {
            assert.ok(message.type !== 'error' && message.type !== 'batch-error', 'Écriture WebSocket refusée.');
            const updates = message.type === 'ops' ? message.operations : [message];
            const ack = updates.find(item => item.op?.id === operation.id);
            if (ack) { assert.equal(ack.revision, revision); resolve(); }
          }
        } catch (error) { reject(error); }
      });
    });
  } finally {
    clearTimeout(timer);
    socket.terminate();
  }
}

async function checkBoard(service, path, cookie, revision, objectId, text) {
  const response = await http(service.port, path, { cookie });
  assert.equal(response.status, 200, 'Session synthétique perdue.');
  const board = JSON.parse(response.text);
  assert.equal(board.revision, revision);
  assert.equal(board.objects.length, 1);
  assert.equal(board.objects[0].id, objectId);
  assert.equal(board.objects[0].text, text);
}

/** Dans le conteneur : chaque fichier livré porte l’empreinte relevée à la construction. */
async function checkImageRecord() {
  const { createHash } = await import('node:crypto');
  const { readFileSync } = await import('node:fs');
  const lines = readFileSync('.local/build-record/sha256.txt', 'utf8').trim().split('\n');
  const wrong = lines.filter(line => createHash('sha256').update(readFileSync(line.slice(66))).digest('hex') !== line.slice(0, 64));
  console.log(JSON.stringify({ files: lines.length, wrong: wrong.length }));
}

let failure;
let verdict;
try {
  await pinLocalEngine();
  const imageInfo = await docker(['image', 'inspect', '--format', '{{.Id}} {{.Os}}', image]);
  const [imageId] = imageInfo.split(' ');
  assert.match(imageInfo, /^sha256:[a-f0-9]{64} linux$/u, 'Une image Docker Linux locale est requise.');
  dockerEnvironment = { ...dockerEnvironment, CANEVIF_IMAGE: image };
  await compose('up', '--detach', '--wait', '--no-build', 'postgres');
  await compose('run', '--rm', '--no-deps', '-T', 'schema');
  const front = own('network', 'front');
  await docker(['network', 'create', '--label', label, front]);
  const original = await volume('data');
  const networks = [front, namespace + '_base'];
  const first = await start(imageId, original, networks, 'first', users[0]);
  const invalidHost = await http(first.port, '/api/health', { host: 'blocked.example.test' });
  const invalidOrigin = await http(first.port, '/api/health', { origin: 'https://blocked.example.test' });
  assert.equal(invalidHost.status, 403);
  assert.equal(invalidOrigin.status, 403);
  const document = await http(first.port, '/');
  assert.equal(document.status, 200);
  assert.match(document.headers['content-type'] ?? '', /^text\/html\b/u);

  const account = await http(first.port, '/api/auth/register', {
    method: 'POST', body: { name: 'Compte de recette', email: 'fixture-' + token + '@example.test', password: 'Qa-' + randomUUID() },
  });
  assert.equal(account.status, 201);
  const session = account.headers['set-cookie']?.find(value => value.startsWith('canevif_session='));
  assert.ok(session && /; Secure(?:;|$)/u.test(session) && /; HttpOnly(?:;|$)/u.test(session), 'Cookie sécurisé requis.');
  const cookie = session.split(';')[0];
  const board = await http(first.port, '/api/boards', { method: 'POST', cookie, body: { name: 'Tableau de recette Docker' } });
  assert.equal(board.status, 201);
  const { board: { id: boardId } } = JSON.parse(board.text);
  assert.match(boardId, /^[a-f0-9-]{36}$/u);
  const boardPath = '/api/boards/' + boardId;
  const objectId = randomUUID();
  const firstText = 'Note avant sauvegarde';
  await edit(first, boardPath, cookie, { id: randomUUID(), kind: 'create',
    object: { id: objectId, type: 'sticky', x: 10, y: 20, w: 150, h: 100, text: firstText } }, 1);
  await checkBoard(first, boardPath, cookie, 1, objectId, firstText);
  const record = JSON.parse(await docker(['container', 'exec', first.id, 'node', '--input-type=module', '-e', 'await (' + checkImageRecord.toString() + ')()']));
  assert.ok(record.files > 300 && record.wrong === 0, 'Chaque fichier de l’image doit porter l’empreinte de sa construction.');
  await stop(first);

  const second = await start(imageId, original, networks, 'second', users[1]);
  await checkBoard(second, boardPath, cookie, 1, objectId, firstText);
  const originalText = 'Note après redémarrage';
  await edit(second, boardPath, cookie, { id: randomUUID(), kind: 'update', objectId, patch: { text: originalText } }, 2);
  assert.equal((await inspect('container', second.id)).Config.Labels?.[labelKey], token);
  await docker(['container', 'kill', '--signal=KILL', second.id]);
  const stopped = (await inspect('container', second.id)).State;
  assert.equal(stopped.ExitCode, 137);
  assert.equal(stopped.OOMKilled, false);

  const recovered = await start(imageId, original, networks, 'recovered', users[2]);
  await checkBoard(recovered, boardPath, cookie, 2, objectId, originalText);
  const recoveredText = 'Note après une coupure brutale';
  await edit(recovered, boardPath, cookie, { id: randomUUID(), kind: 'update',
    objectId, patch: { text: recoveredText } }, 3);
  await checkBoard(recovered, boardPath, cookie, 3, objectId, recoveredText);
  await stop(recovered);

  verdict = { imageId, linux: true, users, gid: 0, readOnlyRoot: true, capabilitiesDropped: true, tmpfs: true,
    canonicalOrigin: publicOrigin.origin, ingressTransport: 'loopback behind HTTPS termination', secureCookie: true,
    httpAndWebSocket: true, reusedVolume: true, buildRecord: true, recoveredAfterForcedStop: true };
} catch (error) { failure = error; }

try { await cleanupResources(); }
catch (error) {
  if (!failure) failure = error;
  else console.error(error.message);
} finally {
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
}
if (failure) throw failure;
interruption.signal.throwIfAborted();
console.log(JSON.stringify(verdict));
