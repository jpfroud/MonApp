/** Plusieurs serveurs complets sur la même base, et des pages qui écrivent (pods-live.test.mjs, pod-relay.test.mjs). */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { createProcessKeys, processSecret } from '../../../server/process-keys.mjs';
import { account, connectBoard, request } from '../../product/support.mjs';
import { query, relay, root, serviceBase, until } from './support.mjs';

/** Cent ports par fichier d’essai : lancés ensemble, deux fichiers ont des numéros de processus voisins. Un port déjà pris se saute. */
let doors = 4200 + process.pid % 280 * 100;
async function freeDoor() {
  for (;;) {
    const probe = createServer(), port = ++doors;
    if (await new Promise(resolve => probe.once('error', () => resolve(false)).listen(port, '127.0.0.1', () => resolve(true)))) {
      await new Promise(resolve => probe.close(resolve));
      return port;
    }
  }
}
/** Un dossier de clés, effacé à la fin. */
export function keyFolder(current, accepted) {
  const folder = mkdtempSync(join(tmpdir(), 'canevif-cles-'));
  for (const [name, value] of Object.entries({ current, accepted })) if (value) writeFileSync(join(folder, name), value, { mode: 0o600 });
  process.once('exit', () => rmSync(folder, { recursive: true, force: true }));
  return folder;
}
/** Les mêmes clés pour tous les pods d’un essai, tirées au sort. */
const keys = keyFolder(randomBytes(32).toString('hex'));
const key = createProcessKeys(processSecret({ CANEVIF_KEYS: keys }))('pod-relay');
const keyName = createHash('sha256').update('canevif:relais:v1\0').update(key).digest('hex').slice(0, 16);

/** `code` : le dossier d’une autre version de Canevif. */
export async function serve(t, address, name, { limits, code = root, ...env } = {}) {
  const door = name && await freeDoor();
  const child = spawn(process.execPath, [limits ? 'tests/postgres/service/pod-server.mjs' : 'server/index.mjs'], { cwd: code, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, CANEVIF_DB: address, PORT: '0', NODE_NO_WARNINGS: '1', NODE_ENV: 'test', CANEVIF_BOARD_DESKS: '2',
      ...name && { CANEVIF_POD_PORT: String(door), CANEVIF_KEYS: keys, CANEVIF_POD_NAME: name, CANEVIF_POD_IP: '127.0.0.1' }, ...limits && { POD_LIMITS: JSON.stringify(limits) }, ...env } });
  t.after(() => { child.kill('SIGCONT'); child.kill('SIGKILL'); });
  child.said = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { child.said += text; });
  const url = await until(() => { if (child.exitCode !== null) throw new Error(child.said); return /Canevif · (http:\S+)/u.exec(child.said)?.[1]; }, 30_000);
  return { child, name, url, door, key, keyName };
}
export const status = (server, board, cookie) => new Promise((resolve, reject) => {
  const socket = new WebSocket(`${server.url.replace('http', 'ws')}/api/boards/${board}/live`, { headers: { Cookie: cookie, Origin: server.url } });
  socket.on('unexpected-response', (_, response) => { resolve(response.statusCode); socket.terminate(); });
  socket.on('open', () => { resolve(101); socket.terminate(); });
  socket.on('error', reject);
});
/** Une page qui écrit sans relâche, se reconnecte au serveur qui la prend et renvoie ce qui n’est pas confirmé. */
export function page(servers, board, cookie, { patience = 12_000, pace = 20 } = {}) {
  const confirmed = new Set();
  let live, scope, pending;
  let stopped = false;
  let reconnections = 0;
  let longest = 0;
  let last = performance.now();
  const codes = [];
  const delays = [];
  const working = (async () => {
    for (let turn = 0; !stopped; turn++) {
      try {
        if (!live) {
          const next = connectBoard(servers[turn % servers.length].url, board, cookie);
          const silent = setTimeout(() => next.socket.terminate(), patience);
          await next.open.finally(() => clearTimeout(silent));
          scope = (await next.next(({ type }) => type === 'snapshot')).draftScope;
          live = next;
          next.gone = once(next.socket, 'close').then(() => { throw new Error('fermée'); });
          next.gone.catch(() => {});
          next.socket.once('close', code => { if (!stopped) codes.push(live === next ? code : 'délai de la page'); });
          reconnections++;
        }
        pending ??= { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 80, h: 60, text: 'Idée' } };
        const { id } = pending;
        const answer = live.next(({ opId, op }) => opId === id || op?.id === id, 5000);
        const sent = performance.now();
        live.send({ type: 'op', draftScope: scope, op: pending });
        const { type, code } = await Promise.race([answer, live.gone]);
        if (type === 'error') throw new Error(`refus ${code}`);
        confirmed.add(pending.object.id);
        delays.push(performance.now() - sent);
        longest = Math.max(longest, performance.now() - last);
        last = performance.now();
        pending = undefined;
        await pause(pace); // Au-delà de 120 messages par seconde, le serveur ferme la page.
      } catch { const dropped = live; live = undefined; dropped?.socket.terminate(); await pause(50); }
    }
    live?.socket.terminate();
  })();
  return { confirmed, codes, delays, longest: () => Math.round(longest), reconnections: () => reconnections, async stop() { stopped = true; await working; } };
}
export async function workshop(t, { through, limits, accounts = 2 } = {}) {
  const base = await serviceBase(t);
  const link = through && await relay(t);
  const servers = await Promise.all([serve(t, base.address(link?.directory), 'pod-a', { limits }), serve(t, base.address(), 'pod-b', { limits })]);
  const people = await Promise.all(Array.from({ length: accounts }, (_, index) => account(servers[index % 2].url, ['Nour', 'Luc'][index] ?? `Personne ${index}`)));
  const { data } = await request(servers[0].url, '/api/boards', { cookie: people[0].cookie, method: 'POST', body: { name: 'Atelier' } });
  const board = data.board.id;
  for (const { email } of people.slice(1)) {
    const shared = await request(servers[0].url, `/api/boards/${board}/share`, { cookie: people[0].cookie, method: 'POST', body: { email, role: 'editor' } });
    assert.ok(shared.status < 300);
  }
  return { base, link, servers, people, board };
}
export const stored = async (base, board) => new Set((await query(base.name, 'SELECT id FROM board_objects WHERE board_id = $1', [board])).map(({ id }) => id));
export const holder = async (base, board) => (await query(base.name, 'SELECT p.name FROM cv_leases l JOIN cv_pods p ON p.number = l.pod WHERE l.subject = $1', [board]))[0]?.name;
