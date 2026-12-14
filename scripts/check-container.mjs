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
const namespace = 'monapp-smoke-' + token;
const labelKey = 'com.monapp.qa.run';
const label = labelKey + '=' + token;
const publicOrigin = new URL('https://monapp.example.test');
const dataPath = '/var/lib/monapp';
const dbPath = dataPath + '/monapp.sqlite';
const backupFile = 'smoke-backup.sqlite';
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
  const marker = '/tmp/monapp-smoke-probe';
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

async function start(imageId, data, suffix, uid, { rolling = false } = {}) {
  const name = own('container', suffix);
  const id = await docker(['container', 'run', '--detach', ...sandbox(name, uid),
    '--publish', '127.0.0.1::4173', '--mount', mount(data, dataPath),
    '--env', 'MONAPP_PUBLIC_ORIGIN=' + publicOrigin.origin,
    ...(rolling ? ['--env', 'MONAPP_ROLLING=1'] : []), imageId], { timeout: 60_000 });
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

async function checkImageRecord() {
  const { createHash } = await import('node:crypto');
  const { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { checkManagedRelease } = await import('./scripts/managed-release-preflight.mjs');
  const releasePath = process.cwd();
  const manifest = readFileSync(join(releasePath, '.local', 'build-record', 'sha256.txt'));
  const digest = createHash('sha256').update(manifest).digest('hex');
  const databasePath = process.argv[1];
  const stoppedDatabaseSha256 = createHash('sha256').update(readFileSync(databasePath)).digest('hex');
  const temporary = mkdtempSync(join(tmpdir(), 'monapp-smoke-registry-'));
  const registryPath = join(temporary, 'approved.json');
  try {
    writeFileSync(registryPath, JSON.stringify({ [digest]: { sso: 'pre-sso', facilitatorLock: 'sqlite-v2' } }), { flag: 'wx' });
    console.log(JSON.stringify(checkManagedRelease({ releasePath, registryPath, databasePath, stoppedDatabaseSha256 })));
  } finally {
    unlinkSync(registryPath);
    rmdirSync(temporary);
  }
}

// Copy a verified single-file archive between the two owned volumes without host bind mounts.
async function restoreArchive() {
  const assert = (await import('node:assert/strict')).default;
  const { copyFileSync, chmodSync, constants } = await import('node:fs');
  const { DatabaseSync } = await import('node:sqlite');
  const [source, destination] = process.argv.slice(1);
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    assert.equal(db.prepare('PRAGMA quick_check').get().quick_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); }
  process.umask(0o007);
  copyFileSync(source, destination, constants.COPYFILE_EXCL);
  chmodSync(destination, 0o660);
}

let failure;
let verdict;
try {
  await pinLocalEngine();
  const imageInfo = await docker(['image', 'inspect', '--format', '{{.Id}} {{.Os}}', image]);
  const [imageId] = imageInfo.split(' ');
  assert.match(imageInfo, /^sha256:[a-f0-9]{64} linux$/u, 'Une image Docker Linux locale est requise.');
  const original = await volume('data');
  const first = await start(imageId, original, 'first', users[0]);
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
  const session = account.headers['set-cookie']?.find(value => value.startsWith('monapp_session='));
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
  const archive = dataPath + '/' + backupFile;
  await docker(['container', 'exec', first.id, 'node', 'scripts/backup.mjs', '--db', dbPath, '--out', archive]);
  const preflight = JSON.parse(await docker(['container', 'exec', first.id, 'node', '--input-type=module', '-e',
    'await (' + checkImageRecord.toString() + ')()', archive]));
  assert.equal(preflight.safe, true, 'Le manifeste de l’image et la sauvegarde doivent passer le contrôle de retour.');
  assert.ok(['absent', 'disabled'].includes(preflight.policyState));
  assert.equal(preflight.databaseInspection, 'stopped-immutable');
  assert.equal(preflight.facilitatorLockState, 'empty');
  assert.equal(preflight.facilitatorLockSchema, 'sqlite-v2');
  assert.equal(preflight.facilitatorLockContract, 'sqlite-v2');
  await stop(first);

  const second = await start(imageId, original, 'second', users[1]);
  await checkBoard(second, boardPath, cookie, 1, objectId, firstText);
  const originalText = 'Note dans le volume d’origine après redémarrage';
  await edit(second, boardPath, cookie, { id: randomUUID(), kind: 'update', objectId, patch: { text: originalText } }, 2);
  const restoredVolume = await volume('restored');
  const copier = own('container', 'restore-copy');
  await docker(['container', 'run', ...sandbox(copier, users[1]), '--network=none',
    '--mount', mount(original, '/source', true), '--mount', mount(restoredVolume, dataPath),
    '--entrypoint', 'node', imageId, '--input-type=module', '-e',
    'await (' + restoreArchive.toString() + ')()', '/source/' + backupFile, dbPath], { timeout: 60_000 });
  const restored = await start(imageId, restoredVolume, 'restored-app', users[2]);
  await checkBoard(restored, boardPath, cookie, 1, objectId, firstText);
  const restoredText = 'Note dans la base restaurée';
  await edit(restored, boardPath, cookie, { id: randomUUID(), kind: 'update', objectId, patch: { text: restoredText } }, 2);
  await checkBoard(restored, boardPath, cookie, 2, objectId, restoredText);
  await checkBoard(second, boardPath, cookie, 2, objectId, originalText);
  await stop(restored);

  const permissions = await docker(['container', 'exec', second.id, 'node', '--input-type=module', '-e',
    "import { statSync } from 'node:fs'; console.log(JSON.stringify(process.argv.slice(1).map(path => statSync(path).mode & 0o777)));",
    dbPath, dbPath + '-wal', dbPath + '-shm']);
  assert.deepEqual(JSON.parse(permissions), [0o660, 0o660, 0o660]);
  assert.equal((await inspect('container', second.id)).Config.Labels?.[labelKey], token);
  await docker(['container', 'kill', '--signal=KILL', second.id]);
  const stopped = (await inspect('container', second.id)).State;
  assert.equal(stopped.ExitCode, 137);
  assert.equal(stopped.OOMKilled, false);

  const recovered = await start(imageId, original, 'recovered', users[2]);
  await checkBoard(recovered, boardPath, cookie, 2, objectId, originalText);
  const recoveredText = 'Note après reprise du journal';
  await edit(recovered, boardPath, cookie, { id: randomUUID(), kind: 'update',
    objectId, patch: { text: recoveredText } }, 3);
  await checkBoard(recovered, boardPath, cookie, 3, objectId, recoveredText);
  await stop(recovered);

  const firstRolling = await start(imageId, original, 'rolling-source', users[2], { rolling: true });
  assert.equal((await http(firstRolling.port, '/api/ready')).status, 200);
  const secondRolling = await start(imageId, original, 'rolling-target', users[2], { rolling: true });
  const finalText = 'Note après bascule entre deux conteneurs';
  await checkBoard(firstRolling, boardPath, cookie, 3, objectId, recoveredText);
  await edit(firstRolling, boardPath, cookie, { id: randomUUID(), kind: 'update',
    objectId, patch: { text: finalText } }, 4);
  await checkBoard(secondRolling, boardPath, cookie, 4, objectId, finalText);
  await stop(firstRolling);
  await checkBoard(secondRolling, boardPath, cookie, 4, objectId, finalText);
  await stop(secondRolling);

  verdict = { imageId, linux: true, users, gid: 0, readOnlyRoot: true, capabilitiesDropped: true, tmpfs: true,
    canonicalOrigin: publicOrigin.origin, ingressTransport: 'loopback behind HTTPS termination', secureCookie: true,
    httpAndWebSocket: true, reusedVolume: true, restoredBackup: true, rollbackManifest: true, isolatedState: true,
    recoveredAfterForcedStop: true, rollingSharedVolume: true };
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
