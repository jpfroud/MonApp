/**
 * Coût de l’atelier enregistré : une présentation suivie par 119 pages, puis des changements de groupe, sur un seul serveur.
 *   tests/postgres/start.sh DOSSIER ; CANEVIF_TEST_POSTGRES=DOSSIER node tests/postgres/service/workshop-load.mjs [--steps 80]
 * Rend, en millisecondes, le délai entre la commande et son arrivée chez chaque page, l’entrée d’une page, et le processeur du serveur.
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { account, request } from '../../product/support.mjs';
import { serve } from './pod-servers.mjs';
import { serviceBase, until } from './support.mjs';

const option = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? fallback : Number(process.argv[at + 1]); };
const steps = option('steps', 80);
const undo = [];
const scope = { after: work => undo.unshift(work) };
const at = (values, part) => Math.round(values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * part))] * 10) / 10;
const spread = values => ({ p50: at(values, .5), p95: at(values, .95), p99: at(values, .99) });
const cpu = async ({ child }) => { const fields = (await readFile(`/proc/${child.pid}/stat`, 'utf8')).split(') ')[1].split(' '); return (Number(fields[11]) + Number(fields[12])) / 100; };
try {
  const base = await serviceBase(scope);
  const server = await serve(scope, base.address());
  const people = await Promise.all(Array.from({ length: 6 }, (_, index) => account(server.url, `Personne ${index}`)));
  const [host] = people;
  const call = (path, body) => request(server.url, path, { cookie: host.cookie, method: 'POST', body });
  const frames = Array.from({ length: 10 }, (_, index) => ({ id: randomUUID(), type: 'frame', text: `Zone ${index}`, x: index * 500, y: 0, w: 420, h: 270 }));
  const { board } = (await call('/api/boards/import', { name: 'Banc', objects: frames })).data;
  for (const { email } of people.slice(1)) await call(`/api/boards/${board.id}/share`, { email, role: 'editor' });
  const entries = [];
  const pages = [];
  for (let index = 0; index < 120; index++) {
    const person = people[index % people.length];
    const started = performance.now();
    const socket = new WebSocket(`${server.url.replace('http', 'ws')}/api/boards/${board.id}/live?presentationVeil=1&presentationComments=1&presentationCommentPosting=1&account=${person.id}&page=canevif&tab=${randomUUID()}`, { headers: { Cookie: person.cookie, Origin: server.url } });
    const page = { person, socket, on: () => {} };
    page.snapshot = await new Promise(resolve => socket.on('message', raw => { const message = JSON.parse(raw); if (message.type === 'snapshot') resolve(message); else page.on(message); }));
    page.send = (type, fields) => socket.send(JSON.stringify({ type, draftScope: page.snapshot.draftScope, ...fields }));
    entries.push(performance.now() - started);
    pages.push(page);
  }
  const deck = pages[0].snapshot.objects;
  const delays = [];
  let shown, sent, arrived;
  for (const page of pages) page.on = ({ type, presentation }) => { if (type !== 'shared-presentation' || !presentation) return; if (page === pages[0]) shown = presentation; if (presentation.step === sent?.step) { delays.push(performance.now() - sent.at); arrived++; } };
  pages[0].send('shared-presentation-start');
  await until(() => shown);
  let before = await cpu(server);
  let began = performance.now();
  for (let step = 1; step <= steps; step++) {
    arrived = 0;
    sent = { step, at: performance.now() };
    pages[0].send('shared-presentation-frame', { id: shown.id, step: step - 1, frameId: deck[step % deck.length].id });
    while (arrived < pages.length) await pause(1);
    await pause(100);
  }
  const presented = { ...spread(delays), processeur: Math.round((await cpu(server) - before) / (performance.now() - began) * 1e5) / 100 };
  pages[0].send('shared-presentation-stop', { id: shown.id });
  await pause(300);
  let group;
  for (const page of pages) page.on = ({ type, session }) => { if (type === 'breakout-state' && session) { page.group = session; if (page === pages[0]) group = session; page.changed?.(session); } };
  pages[0].send('breakout-start', { rooms: deck.slice(0, 5).map(({ id }, index) => ({ frameId: id, name: `Groupe ${index}` })), assignments: [] });
  await until(() => group);
  const joins = [];
  before = await cpu(server);
  began = performance.now();
  for (let turn = 0; turn < steps; turn++) {
    const page = pages[1 + turn % 5];
    const frameId = deck[(turn + Math.floor(turn / 5)) % 5].id;
    if (page.group.frameId !== frameId) {
      const started = performance.now();
      const done = new Promise(resolve => { page.changed = ({ frameId: now }) => { if (now === frameId) resolve(); }; });
      page.send('breakout-join', { id: group.id, frameId });
      await done;
      joins.push(performance.now() - started);
    }
    await pause(100);
  }
  console.log(JSON.stringify({ entree: spread(entries), presentation: presented, groupes: { ...spread(joins), processeur: Math.round((await cpu(server) - before) / (performance.now() - began) * 1e5) / 100 } }));
  for (const { socket } of pages) socket.terminate();
} finally { for (const work of undo) await work(); }
process.exit();
