/**
 * Banc du relais entre pods : 120 éditeurs d’un même tableau, chacun une écriture et une position de curseur toutes les 1,5 s, soit 80 écritures par seconde, par le relais et sans lui.
 *   tests/postgres/start.sh DOSSIER ; CANEVIF_TEST_POSTGRES=DOSSIER node tests/postgres/service/relay-load.mjs [--people 120] [--seconds 9] [--pace 1500]
 * Deux passages par disposition, sur les mêmes serveurs. Rend délais, processeur des deux pods, pertes et doubles.
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { connectBoard } from '../../product/support.mjs';
import { holder, stored, workshop } from './pod-servers.mjs';

const option = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? fallback : Number(process.argv[at + 1]); };
const [people, seconds, pace] = [option('people', 120), option('seconds', 9), option('pace', 1500)];
const undo = [];
const scope = { after: work => undo.unshift(work) };
const at = (values, part) => values.length ? Math.round(values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * part))] * 10) / 10 : undefined;
const cpu = async ({ child }) => { const fields = (await readFile(`/proc/${child.pid}/stat`, 'utf8')).split(') ')[1].split(' '); return (Number(fields[11]) + Number(fields[12])) / 100; };

async function play(scene, label, serverOf) {
  const { base, servers, people: accounts, board } = scene;
  const before = (await stored(base, board)).size;
  const entries = [];
  const lives = await Promise.all(Array.from({ length: people }, async (_, index) => {
    await pause(index * 15);
    const started = performance.now();
    // Trente pages d’un même compte au plus : la limite est de quarante.
    const { url } = serverOf(index);
    const socket = new WebSocket(`${url.replace('http', 'ws')}/api/boards/${board}/live?cursorPaths=1`, { headers: { Cookie: accounts[index % accounts.length].cookie, Origin: url } });
    const live = { socket, waiting: undefined, send: message => socket.send(JSON.stringify(message)) };
    // Seuls le premier contenu et les réponses se décodent : le banc ne doit pas être ce qui ralentit.
    const snapshot = Promise.withResolvers();
    socket.on('message', raw => {
      if (!live.scope) { const first = JSON.parse(raw); if (first.type === 'snapshot') { live.scope = first.draftScope; snapshot.resolve(); } return; }
      // L’auteur apprend son écriture par un accusé, ou en la recevant comme les autres.
      if (live.waiting && raw.includes(live.waiting.id)) live.waiting.resolve({ type: raw.includes('"type":"error"') ? 'error' : 'ack' });
    });
    await snapshot.promise;
    entries.push(performance.now() - started);
    return live;
  }));
  const spent = await Promise.all(servers.map(cpu));
  const delays = [[], []];
  const seen = [[], []];
  const born = new Map();
  let refused = 0;
  let acked = 0;
  for (const [index, live] of lives.entries()) if (index < 2) live.socket.on('message', raw => {
    for (const [, id] of String(raw).matchAll(/"id":"([a-f0-9-]{36})","kind":"create"/gu)) if (born.has(id)) seen[Number(serverOf(index) !== servers[0])].push(performance.now() - born.get(id));
  });
  const began = performance.now();
  await Promise.all(lives.map(async (live, index) => {
    const far = Number(serverOf(index) !== servers[0]);
    await pause(index * pace / people);
    for (let turn = 0; performance.now() - began < seconds * 1000; turn++) {
      const due = began + index * pace / people + turn * pace;
      await pause(Math.max(0, due - performance.now()));
      const op = { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', x: index * 90, y: turn * 70, w: 80, h: 60, text: 'Idée' } };
      const answer = new Promise(resolve => { live.waiting = { id: op.id, resolve }; });
      born.set(op.id, performance.now());
      live.send({ type: 'presence', x: turn, y: index, active: true });
      live.send({ type: 'op', draftScope: live.scope, op });
      const { type } = await answer;
      live.waiting = undefined;
      delays[far].push(performance.now() - born.get(op.id));
      if (type === 'error') refused++; else acked++;
    }
  }));
  const time = (performance.now() - began) / 1000;
  const used = await Promise.all(servers.map(cpu));
  for (const { socket } of lives) socket.terminate();
  const after = (await stored(base, board)).size;
  console.log(JSON.stringify({ label, holder: await holder(base, board), entree_p95: at(entries, .95), accusés: acked, refusés: refused, enregistrés: after - before,
    direct: { p50: at(delays[0], .5), p95: at(delays[0], .95), p99: at(delays[0], .99) }, relais: { p50: at(delays[1], .5), p95: at(delays[1], .95), p99: at(delays[1], .99) },
    vu: { direct: at(seen[0], .95), relais: at(seen[1], .95) }, processeur: used.map((value, index) => Math.round((value - spent[index]) / time * 1000) / 1000) }));
  if (acked !== after - before) process.exitCode = 1;
}
try {
  const scene = await workshop(scope, { accounts: 6 });
  const { servers: [a, b], people: accounts, board } = scene;
  const keep = connectBoard(a.url, board, accounts[0].cookie);
  await keep.open;
  // Dans un ordre, puis dans l’autre : le tableau grossit d’un passage à l’autre.
  const plans = [['tous sur le pod du tableau', () => a], ['moitié par le relais', index => index % 2 ? b : a], ['tous par le relais', () => b]];
  for (const [label, serverOf] of [...plans, ...plans.toReversed()]) { await play(scene, label, serverOf); await pause(500); }
  keep.socket.terminate();
} finally { for (const work of undo) await work(); }
