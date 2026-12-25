/** Deux serveurs complets sur la même base, sous le réglage d’essai : des pages ouvertes, un pod figé, isolé ou tué, et rien de confirmé ne se perd. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { describe, test } from 'node:test';
import { WebSocket } from 'ws';
import { account, connectBoard, request } from '../../product/support.mjs';
import { query, relay, root, serviceBase, until } from './support.mjs';

const options = { timeout: 90_000 };
const keys = mkdtempSync(join(tmpdir(), 'canevif-cles-'));
writeFileSync(join(keys, 'current'), randomBytes(32).toString('hex'), { mode: 0o600 });
process.once('exit', () => rmSync(keys, { recursive: true, force: true }));
let doors = 4200 + process.pid % 1000;

async function serve(t, address, name, env = {}) {
  const child = spawn(process.execPath, ['server/index.mjs'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, MONAPP_DB: address, PORT: '0', NODE_NO_WARNINGS: '1', NODE_ENV: 'test', MONAPP_PODS_TRIAL: '1', MONAPP_BOARD_DESKS: '2',
      ...name && { MONAPP_POD_PORT: String(++doors), MONAPP_POD_NAME: name, MONAPP_POD_IP: '127.0.0.1', MONAPP_KEYS: keys }, ...env } });
  t.after(() => { child.kill('SIGCONT'); child.kill('SIGKILL'); });
  child.said = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { child.said += text; });
  const url = await until(() => { if (child.exitCode !== null) throw new Error(child.said); return /MonApp · (http:\S+)/u.exec(child.said)?.[1]; }, 30_000);
  return { child, name, url };
}
const status = (server, board, cookie) => new Promise((resolve, reject) => {
  const socket = new WebSocket(`${server.url.replace('http', 'ws')}/api/boards/${board}/live`, { headers: { Cookie: cookie, Origin: server.url } });
  socket.on('unexpected-response', (_, response) => { resolve(response.statusCode); socket.terminate(); });
  socket.on('open', () => { resolve(101); socket.terminate(); });
  socket.on('error', reject);
});
/** Une page qui écrit sans relâche, se reconnecte au serveur qui la prend et renvoie ce qui n’est pas confirmé. */
function page(servers, board, cookie) {
  const confirmed = new Set();
  let live, scope, pending;
  let stopped = false;
  let reconnections = 0;
  const working = (async () => {
    for (let turn = 0; !stopped; turn++) {
      try {
        if (!live) {
          const next = connectBoard(servers[turn % servers.length].url, board, cookie);
          await Promise.race([next.open, pause(1500).then(() => { next.socket.terminate(); throw new Error('muet'); })]);
          scope = (await next.next(({ type }) => type === 'snapshot')).draftScope;
          live = next;
          reconnections++;
        }
        pending ??= { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 80, h: 60, text: 'Idée' } };
        const { id } = pending;
        const answer = live.next(({ opId, op }) => opId === id || op?.id === id, 1500);
        live.send({ type: 'op', draftScope: scope, op: pending });
        const { type, code } = await answer;
        if (type === 'error') throw new Error(`refus ${code}`);
        confirmed.add(pending.object.id);
        pending = undefined;
      } catch { live?.socket.terminate(); live = undefined; await pause(50); }
    }
    live?.socket.terminate();
  })();
  return { confirmed, reconnections: () => reconnections, async stop() { stopped = true; await working; } };
}
async function workshop(t, { through } = {}) {
  const base = await serviceBase(t);
  const link = through && await relay(t);
  const servers = [await serve(t, base.address(link?.directory), 'pod-a'), await serve(t, base.address(), 'pod-b')];
  const people = [await account(servers[0].url, 'Nour'), await account(servers[1].url, 'Luc')];
  const { data } = await request(servers[0].url, '/api/boards', { cookie: people[0].cookie, method: 'POST', body: { name: 'Atelier' } });
  const board = data.board.id;
  const shared = await request(servers[0].url, `/api/boards/${board}/share`, { cookie: people[0].cookie, method: 'POST', body: { email: people[1].email, role: 'editor' } });
  assert.ok(shared.status < 300);
  return { base, link, servers, people, board };
}
const stored = async (base, board) => new Set((await query(base.name, 'SELECT id FROM board_objects WHERE board_id = $1', [board])).map(({ id }) => id));
const holder = async (base, board) => (await query(base.name, 'SELECT p.name FROM cv_leases l JOIN cv_pods p ON p.number = l.pod WHERE l.subject = $1', [board]))[0]?.name;

describe('pods, serveur complet', { concurrency: 2 }, () => {
  test('deux pods sans clé commune ne démarrent pas, et le disent', options, async t => {
    const base = await serviceBase(t);
    await assert.rejects(serve(t, base.address(), 'pod-a', { MONAPP_KEYS: undefined }), /MONAPP_KEYS : plusieurs pods partagent des clés/u);
  });

  test('un tableau ouvert sur un pod se refuse sur l’autre, sans le dire à qui n’y a pas droit ; il passe à l’autre une fois fermé', options, async t => {
    const { base, servers: [a, b], people, board } = await workshop(t);
    const live = connectBoard(a.url, board, people[0].cookie);
    await live.open;
    await live.next(({ type }) => type === 'snapshot');
    assert.equal(await holder(base, board), 'pod-a');
    assert.equal(await status(b, board, people[1].cookie), 503);
    const stranger = await account(b.url, 'Ana');
    assert.equal(await status(b, board, stranger.cookie), 404);
    assert.equal(await status(b, randomUUID(), stranger.cookie), 404);
    // Ouvert ici, ouvert ailleurs ou inexistant : une écriture d’une personne sans droit reçoit la même réponse.
    const ask = (server, target) => request(server.url, `/api/boards/${target}/comments`, { cookie: stranger.cookie, method: 'POST', body: { text: 'Bonjour', x: 0, y: 0 } });
    const answers = [await ask(a, board), await ask(b, board), await ask(a, randomUUID()), await ask(b, randomUUID())].map(({ status: code, data: said }) => ({ code, said }));
    for (const answer of answers) assert.deepEqual(answer, answers[0]);
    assert.equal(answers[0].code, 404);
    live.socket.close();
    await until(async () => await status(b, board, people[1].cookie) === 101);
    assert.equal(await holder(base, board), 'pod-b');
    a.child.kill('SIGTERM');
    assert.deepEqual(await once(a.child, 'exit'), [0, null], a.child.said);
    assert.deepEqual(await query(base.name, 'SELECT name FROM cv_pods'), [{ name: 'pod-b' }]);
  });

  for (const [what, act] of [
    ['figé', async ({ servers: [a] }) => { a.child.kill('SIGSTOP'); return () => a.child.kill('SIGCONT'); }],
    ['isolé de la base', async ({ link }) => { await link.cut(); return () => link.restore(); }],
    ['tué', async ({ servers: [a] }) => { a.child.kill('SIGKILL'); return () => {}; }],
  ]) test(`pod ${what} : les pages passent à l’autre et rien de confirmé ne se perd`, options, async t => {
    const scene = await workshop(t, { through: what.startsWith('isolé') });
    const { base, servers, people, board } = scene;
    // Le tableau s’ouvre d’abord sur le premier pod, celui qui va faillir : sans relais entre pods (D4), les deux pages y sont.
    const first = connectBoard(servers[0].url, board, people[0].cookie);
    await first.open;
    const pages = people.map(({ cookie }) => page(servers, board, cookie));
    await until(() => pages.every(({ confirmed }) => confirmed.size > 10));
    first.socket.close();
    assert.equal(await holder(base, board), 'pod-a');
    const before = pages.map(({ confirmed }) => confirmed.size);
    const undo = await act(scene);
    const since = performance.now();
    await until(async () => await holder(base, board) === 'pod-b', 20_000);
    await until(() => pages.every(({ confirmed }, index) => confirmed.size > before[index] + 10), 20_000);
    t.diagnostic(`les deux pages écrivent de nouveau ${Math.round(performance.now() - since)} ms après`);
    await undo();
    await pause(2500);
    for (const item of pages) await item.stop();
    assert.equal(await holder(base, board), 'pod-b');
    const kept = await stored(base, board);
    for (const { confirmed } of pages) for (const id of confirmed) assert.ok(kept.has(id), 'écriture confirmée perdue');
  });
});
