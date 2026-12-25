/**
 * Sous-groupes repris après une longue coupure, sur deux vrais pods (lot 44, étape D6). La page revient au bout de 4 min 50 sur le premier pod ; l’autre doit
 * encore refuser l’archive du tableau, même après le ménage des lignes oubliées. Le temps ne s’attend pas : la ligne est vieillie en base.
 *   tests/kubernetes/epreuves.sh prepare && node tests/kubernetes/sous-groupes.mjs     (cluster jetable seulement)
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import https from 'node:https';
import { setTimeout as pause } from 'node:timers/promises';
import { WebSocket } from 'ws';

const context = ['--context', process.env.EPREUVES_CONTEXTE ?? 'kind-canevif-epreuves', '--namespace', 'canevif'];
const kube = (...args) => execFileSync('kubectl', [...context, ...args], { encoding: 'utf8' }).trim();
const sql = text => kube('exec', 'canevif-postgres-0', '--', 'psql', '-h', '/run/postgresql', '-d', 'canevif', '-tAc', text);
const origin = process.env.CANEVIF_URL ?? 'https://canevif.test:30443';
const base = { Host: new URL(origin).host, Origin: origin };
const names = JSON.parse(kube('get', 'pods', '-l', 'app.kubernetes.io/name=canevif', '-o', 'json')).items.filter(({ metadata }) => !metadata.deletionTimestamp).map(({ metadata }) => metadata.name);
assert.ok(names.length >= 2, 'il faut deux pods');
// Le certificat est celui du cluster jetable, joint ici par une adresse de passage.
const tls = { rejectUnauthorized: false, servername: new URL(origin).hostname };

const doors = [];
try {
  const pods = [];
  for (const [at, name] of names.slice(0, 2).entries()) {
    const door = spawn('kubectl', [...context, 'port-forward', `pod/${name}`, `${31480 + at}:4173`], { stdio: ['ignore', 'pipe', 'inherit'] });
    doors.push(door);
    await once(door.stdout, 'data');
    pods.push({ name, port: 31480 + at });
  }
  const [a, b] = pods;
  const call = ({ port }, method, path, { cookie, account, body } = {}) => new Promise((resolve, reject) => {
    const data = body && JSON.stringify(body);
    https.request({ host: '127.0.0.1', port, path, method, agent: false, ...tls, headers: { ...base, ...cookie && { Cookie: cookie }, ...account && { 'X-Canevif-Account': account },
      ...data && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } } }, async response => {
      const chunks = [];
      for await (const chunk of response) chunks.push(chunk);
      const text = Buffer.concat(chunks).toString();
      resolve({ status: response.statusCode, cookie: response.headers['set-cookie']?.[0]?.split(';')[0], data: /json/u.test(response.headers['content-type']) ? JSON.parse(text) : undefined });
    }).once('error', reject).end(data);
  });
  const { cookie, data: { user } } = await call(a, 'POST', '/api/auth/register', { body: { name: 'Nour', email: `${randomUUID()}@example.test`, password: randomUUID() } });
  const who = { cookie, account: user.id };
  const frames = [0, 1].map(at => ({ id: randomUUID(), type: 'frame', x: at * 500, y: 0, w: 400, h: 300, text: `Cadre ${at}` }));
  const board = (await call(a, 'POST', '/api/boards/import', { ...who, body: { name: 'Atelier', objects: frames } })).data.board.id;
  const other = (await call(b, 'POST', '/api/boards', { ...who, body: { name: 'Autre' } })).data.board.id;
  const archive = async () => (await call(b, 'POST', '/api/boards/native-archive-batch', { ...who, body: { boardIds: [board, other] } })).status;
  const tab = randomUUID();
  const open = async () => {
    const socket = new WebSocket(`wss://127.0.0.1:${a.port}/api/boards/${board}/live?page=canevif&tab=${tab}`, { ...tls, headers: { ...base, Cookie: cookie } });
    const inbox = [];
    socket.on('message', raw => inbox.push(JSON.parse(raw)));
    const next = async wanted => { for (let tries = 0; tries < 200; tries++) { const found = inbox.find(wanted); if (found) return found; await pause(50); } throw new Error(`jamais reçu ; reçus : ${inbox.map(({ type }) => type)}`); };
    return { socket, next, scope: (await next(({ type }) => type === 'snapshot')).draftScope };
  };

  assert.equal(await archive(), 200, 'sans sous-groupes, l’archive se rend');
  const page = await open();
  page.socket.send(JSON.stringify({ type: 'breakout-start', draftScope: page.scope, rooms: frames.map(({ id }, at) => ({ frameId: id, name: `Groupe ${at}` })), assignments: [], lockNavigation: false }));
  await page.next(({ type, session }) => type === 'breakout-state' && session);
  await pause(500);
  assert.equal(await archive(), 403, 'pendant les sous-groupes, l’autre pod refuse');
  page.socket.terminate();
  // Le temps que la salle se ferme : encore en mémoire, elle garderait une ligne qui n’a, en vrai, jamais plus d’une minute.
  await pause(4000);
  assert.equal(sql(`UPDATE live_workshops SET touched_at = (extract(epoch FROM clock_timestamp()) * 1000)::bigint - 290000 WHERE board_id = '${board}'`), 'UPDATE 1');
  const back = await open();
  await back.next(({ type, session }) => type === 'breakout-state' && session);
  await pause(500);
  sql(`UPDATE live_workshops SET touched_at = touched_at - 20000 WHERE board_id = '${board}'`);
  sql('DELETE FROM live_workshops WHERE touched_at <= (extract(epoch FROM clock_timestamp()) * 1000)::bigint - 300000');
  assert.equal(await archive(), 403, 'repris après 4 min 50, l’autre pod refuse encore');
  back.socket.terminate();
  console.log(`sous-groupes repris sur ${a.name}, archive refusée par ${b.name} : oui`);
} finally { for (const door of doors) door.kill(); }
