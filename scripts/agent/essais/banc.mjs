// Banc d'une version : une ou plusieurs images servent tour à tour la même base PostgreSQL, celle de compose.yaml.
// Comptes et données inventés. Le code de sortie est 1 si une base n'est pas relue à l'identique ou si une page a planté.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer as createTlsServer, request as secureRequest } from 'node:https';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import * as playwright from '@playwright/test';

const installed = '/opt/pw-browsers/chromium';
/** MOTEUR=firefox ou webkit rejoue la même séance dans un autre moteur. */
const engine = process.env.MOTEUR || 'chromium';
export const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
export const remove = (...args) => { try { docker(...args); } catch { /* Déjà retiré. */ } };
export const freePort = () => new Promise((resolve, reject) => {
  const server = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const root = fileURLToPath(new URL('../../../', import.meta.url));
/** PostgreSQL et ses clés, tels que compose.yaml les décrit, pour un Canevif lancé à part sur le réseau de la machine. `tag` nomme aussi le projet. */
export function database(tag, image) {
  const compose = (...args) => execFileSync('docker', ['compose', '--project-name', tag, '--project-directory', root, '-f', join(root, 'compose.yaml'), ...args], { env: { ...process.env, CANEVIF_IMAGE: image }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  compose('up', '--detach', '--wait', '--wait-timeout', '180', 'postgres');
  const { CANEVIF_DB } = JSON.parse(compose('config', '--format', 'json')).services.canevif.environment;
  const address = docker('inspect', '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', compose('ps', '-q', 'postgres'));
  return {
    /** L'étape de schéma, serveur arrêté, avec le compte propriétaire : à jouer avant chaque image. */
    migrate: (by = image, ...more) => execFileSync('docker', ['compose', '--project-name', tag, '--project-directory', root, '-f', join(root, 'compose.yaml'), 'run', '--rm', '--no-deps', '-T', 'schema', 'node', 'server/postgres/manage.mjs', 'migrate', ...more],
      { env: { ...process.env, CANEVIF_IMAGE: by }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(),
    options: ['--add-host', `postgres:${address}`, '--mount', `type=volume,source=${tag}_canevif-cles,target=/run/canevif,readonly`, '--env', `CANEVIF_DB=${CANEVIF_DB}`],
    drop: () => { try { compose('down', '--volumes', '--timeout', '10'); } catch { /* Déjà retiré. */ } },
  };
}

// Le serveur ne répond qu'à son adresse publique, que « fetch » ne laisse pas choisir.
export const healthy = (port, host) => new Promise(resolve => {
  request({ host: '127.0.0.1', port, path: '/api/health', headers: { Host: host } }, response => { response.resume(); resolve(response.statusCode === 200); }).on('error', () => resolve(false)).end();
});

// Un lien visiteur exige une adresse HTTPS : ce relais la fournit devant le conteneur, comme le routeur d'OpenShift.
export async function secureFront(target) {
  const folder = process.env.CANEVIF_OIDC_BROWSER_CERTS;
  if (!folder) throw new Error('Lancer d’abord : eval "$(scripts/agent/tls-certs.sh)"');
  const front = createTlsServer({ key: readFileSync(join(folder, 'server.key')), cert: readFileSync(join(folder, 'server.pem')) }, (incoming, outgoing) => {
    const relay = request({ host: '127.0.0.1', port: target, method: incoming.method, path: incoming.url, headers: incoming.headers }, answered => {
      outgoing.writeHead(answered.statusCode, answered.headers);
      answered.pipe(outgoing);
    });
    relay.on('error', error => { note('relais coupé', `${incoming.method} ${incoming.url} ${error.code}`); outgoing.destroy(); });
    incoming.pipe(relay);
  });
  front.on('upgrade', (incoming, socket, head) => {
    const relay = connect(target, '127.0.0.1', () => {
      const headers = incoming.rawHeaders.reduce((lines, value, index, all) => index % 2 ? lines : [...lines, `${value}: ${all[index + 1]}`], []);
      relay.write(`${incoming.method} ${incoming.url} HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`);
      relay.write(head);
      relay.pipe(socket).pipe(relay);
    });
    relay.on('error', () => socket.destroy());
    socket.on('error', () => relay.destroy());
  });
  await new Promise(resolve => front.listen(0, '127.0.0.1', resolve));
  return front;
}

export const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==';
export const sticky = (text, x, y, more = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 150, h: 150, ...more });
export const note = (label, value) => console.log(`${label} : ${typeof value === 'string' ? value : JSON.stringify(value)}`);
export const answer = ({ status, body }) => `${status} ${body?.message ?? ''}`.trim();
export const expectSame = (label, left, right) => {
  const same = left.revision === right.revision && JSON.stringify(left.objects) === JSON.stringify(right.objects);
  note(label, same);
  if (!same) process.exitCode = 1;
};

// La première personne possède le tableau ; les autres le rejoignent comme éditeurs, par un lien d'invitation chacune.
// « archive » remplace « objects » par une copie JSON complète, qui sait dire quelles zones sont des grilles.
// « pages » donne à chaque personne sa langue ou sa taille d'écran.
// « secure » sert le tableau en HTTPS, ce qu'exigent les liens visiteurs ; « env » ajoute des réglages du serveur, « options » des capacités annoncées par la liaison en direct.
export async function bench({ first, out, names, objects, archive, env = {}, options = {}, secure = false, pages = [] }, scenario) {
  const tag = `canevif-retour-${randomUUID().slice(0, 8)}`;
  // CANEVIF_ADRESSE désigne un Canevif déjà en marche, par exemple sur PostgreSQL : le banc ne démarre alors aucun conteneur.
  const running = process.env.CANEVIF_ADRESSE;
  const port = await freePort();
  const front = secure && !running ? await secureFront(port) : null;
  const base = running ?? (front ? `https://127.0.0.1:${front.address().port}` : `http://127.0.0.1:${port}`);
  const people = [];
  let serving = false, store;
  mkdirSync(out, { recursive: true });
  docker('volume', 'create', tag);
  const browser = await playwright[engine].launch(engine === 'chromium' && existsSync(installed) ? { executablePath: installed } : {});

  // Une page ouverte retiendrait l'arrêt du serveur.
  const leave = () => Promise.all(people.map(({ page }) => page.goto('/api/health').catch(() => {})));
  const stop = async () => {
    if (!serving) return;
    await leave();
    docker('stop', '--time', '40', tag);
    note('code d’arrêt', docker('inspect', '--format', '{{.State.ExitCode}}', tag));
    docker('rm', tag);
    serving = false;
  };
  // Une commande d'exploitation, serveur arrêté, avec le même compte et le même volume.
  const maintain = async (image, ...command) => {
    await stop();
    return docker('run', '--rm', '--network', 'none', '--read-only', '--cap-drop=ALL', '--user', '12001:0', '--tmpfs', '/tmp:rw,nodev,nosuid,noexec,size=64m,mode=1777',
      '--mount', `type=volume,source=${tag},target=/var/lib/canevif`, ...store.options, image, ...command);
  };
  const serve = async (image, changed = {}) => {
    if (running) return;
    await stop();
    store ??= database(tag, image);
    store.migrate(image);
    docker('run', '--detach', '--name', tag, '--network', 'host', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges=true',
      '--user', '12001:0', '--tmpfs', '/tmp:rw,nodev,nosuid,noexec,size=64m,mode=1777', '--mount', `type=volume,source=${tag},target=/var/lib/canevif`, ...store.options,
      ...Object.entries({ HOST: '127.0.0.1', PORT: port, ...(secure && { CANEVIF_PUBLIC_ORIGIN: base }), ...env, ...changed }).flatMap(([name, value]) => ['--env', `${name}=${value}`]), image);
    serving = true;
    for (let tries = 0; tries < 120; tries += 1) {
      if (await healthy(port, new URL(base).host)) return leave();
      if (docker('inspect', '--format', '{{.State.Running}}', tag) !== 'true') break;
      await delay(250);
    }
    const { stdout, stderr } = spawnSync('docker', ['logs', '--tail', '20', tag], { encoding: 'utf8' });
    throw new Error(`Serveur muet : ${(stdout + stderr).trim()}`);
  };
  const call = async (who, method, path, data, more = {}) => {
    const response = await who.page.request.fetch(path, { method, headers: { 'X-Canevif-Account': who.user.id, Origin: base, ...more }, ...(data !== undefined && { data }) });
    const text = await response.text();
    try { return { status: response.status(), body: JSON.parse(text) }; } catch { return { status: response.status(), body: text.slice(0, 200) }; }
  };

  try {
    await serve(first);
    const contextFor = settings => browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR', baseURL: base, ignoreHTTPSErrors: secure, serviceWorkers: 'block', reducedMotion: 'reduce', ...settings });
    for (const [index, name] of names.entries()) {
      const context = await contextFor(pages[index]);
      const page = await context.newPage();
      const errors = [];
      // WebKit nomme ainsi une lecture coupée parce que la page change d’adresse ; à la même origine, aucun contrôle d’accès ne peut la refuser.
      const cut = message => engine === 'webkit' && message.startsWith(`${base.replace(/^https?:\//u, '')}/api/`) && message.endsWith(' due to access control checks.');
      page.on('pageerror', error => { if (!cut(error.message)) errors.push(error.message); });
      const account = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
      const registered = await page.request.post('/api/auth/register', { data: { name, ...account } });
      people.push({ page, errors, account, user: (await registered.json()).user });
      await page.goto('/api/health');
    }
    const [owner, ...members] = people;
    const imported = await call(owner, 'POST', '/api/boards/import', archive ?? { name: 'Essai de retour', objects }, archive && { 'X-Canevif-Native-Archive-Cell-Formats': '1' });
    if (imported.status !== 201) throw new Error(`Import refusé : ${answer(imported)}`);
    const { id } = imported.body.board;
    const path = `/api/boards/${id}`;
    await call(owner, 'PUT', `${path}/start-view`, { x: 0, y: 0, zoom: 1 });
    for (const member of members) {
      const { body } = await call(owner, 'POST', `${path}/invite`, { role: 'editor' });
      await call(member, 'POST', '/api/invites/redeem', { token: body.token });
    }

    // Sur sa propre liaison, comme la page : envoie une opération, ou lit l'état du tableau si « op » manque.
    const live = (who, op = null, type = 'op') => who.page.evaluate(({ id, op, type, account, extra }) => new Promise(resolve => {
      const options = new URLSearchParams({ account, workshopTools: 1, workshopShapeTools: 1, participantTools: 1, ...extra });
      const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/boards/${id}/live?${options}`);
      const end = value => { clearTimeout(timer); resolve(value); socket.close(); };
      const timer = setTimeout(() => end('sans réponse'), 6000);
      socket.onclose = event => end(`liaison fermée ${event.code} ${event.reason}`);
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.type === 'snapshot') return op ? socket.send(JSON.stringify({ type, draftScope: message.draftScope, op })) : end(message);
        if (message.type === 'error') return end(`refus : ${message.message}`);
        if ([message, ...(message.operations ?? [])].some(item => item.op?.id === op?.id || item.operationId === op?.id)) end('accepté');
      };
    }), { id, op, type, account: who.user.id, extra: options });
    const read = async (who = owner) => (await call(who, 'GET', path)).body;

    await scenario({
      // Une page sans compte, pour un visiteur.
      visit: async settings => (await contextFor(settings)).newPage(),
      people, path, serve, maintain, call, read, live,
      // Arrêt imprévu, au milieu d’un travail : « serve » remet ensuite le serveur en route sur le même volume.
      kill: signal => docker('kill', '--signal', signal, tag),
      find: async text => (await read()).objects.find(object => object.text === text),
      update: (who, object, patch, more = {}) => live(who, { id: randomUUID(), kind: 'update', objectId: object.id, patch, ...more }),
      create: (who, object) => live(who, { id: randomUUID(), kind: 'create', object: { ...sticky('', 200, 300), ...object } }),
      erase: (who, object) => live(who, { id: randomUUID(), kind: 'delete', objectId: object.id }),
      open: async (who, name) => {
        await who.page.goto(`/?board=${id}`);
        await who.page.locator('#connection-status').filter({ hasText: 'En direct' }).waitFor({ timeout: 15_000 });
        await delay(1200);
        await who.page.screenshot({ path: join(out, `${name}.png`) });
      },
    });
    const errors = people.flatMap(person => person.errors);
    note('erreurs de page', errors);
    if (errors.length) process.exitCode = 1;
  } finally {
    await browser.close();
    front?.close();
    front?.closeAllConnections();
    remove('rm', '--force', tag);
    store?.drop();
    remove('volume', 'rm', tag);
  }
}

/** Appelle Canevif en HTTP, ou en HTTPS avec le certificat fabriqué sur place. */
export const call = (base, method, path, { headers = {}, body, host = 'localhost' } = {}) => new Promise((resolve, reject) => {
  if (base.startsWith('http:')) {
    fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Origin: base, ...headers }, body: body && JSON.stringify(body) })
      .then(async answered => resolve({ status: answered.status, cookies: answered.headers.getSetCookie(), body: await answered.json().catch(() => null) }), reject);
    return;
  }
  const sent = secureRequest(base + path, { rejectUnauthorized: false, method, servername: host, headers: { 'Content-Type': 'application/json', Origin: base, ...headers } }, answered => {
    let text = '';
    answered.setEncoding('utf8').on('data', part => { text += part; }).on('end', () => {
      let read = null;
      try { read = JSON.parse(text); } catch { /* Pas du JSON. */ }
      resolve({ status: answered.statusCode, cookies: answered.headers['set-cookie'] ?? [], body: read });
    });
  });
  sent.on('error', reject);
  sent.end(body && JSON.stringify(body));
});

/** Un jeton de lecture et un lien visiteur donnés aujourd’hui : `works` dit plus tard, sous une autre version, s’ils ouvrent encore ce tableau. */
export async function handOut(base, headers, board) {
  const token = await call(base, 'POST', `/api/boards/${board}/read-grants`, { headers, body: { label: 'Suivi', lifetime: '24h' } });
  const link = await call(base, 'POST', `/api/boards/${board}/visitor-link`, { headers, body: { durationHours: 24, role: 'contribute' } });
  if (token.status !== 201 || link.status !== 201) throw new Error(`Jeton ou lien refusé : ${answer(token)} ; ${answer(link)}`);
  return { board, token: token.body.token, link: link.body.token };
}
export async function stillOpen(base, { board, token, link }) {
  const read = await call(base, 'GET', `/api/v1/boards/${board}`, { headers: { Authorization: `Bearer ${token}` } });
  const entered = await call(base, 'POST', '/api/visitors/redeem', { body: { token: link } });
  const seen = await call(base, 'GET', '/api/visitors/board', { headers: { Cookie: entered.cookies.map(line => line.split(';')[0]).join('; ') } });
  return read.status === 200 && entered.status === 200 && seen.status === 200 ? '' : `jeton ${answer(read)} ; lien ${answer(entered)} ; tableau du visiteur ${answer(seen)}`;
}

/** Le nom de l’image d’une version : avant la 1.0.0, « recette- » et les sept premiers caractères du commit. */
export const tagOf = version => (/^[0-9a-f]{7}$/u.test(version) ? `recette-${version}` : version);
