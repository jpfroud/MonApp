/** Des visites et un public devant plusieurs pods : liens, pages de visite, demandes sous l’adresse publique (pod-visits.test.mjs). */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { WebSocket } from 'ws';
import { serve } from './pod-servers.mjs';
import { relay, serviceBase } from './support.mjs';

const host = 'canevif.test';
const headers = { Host: host, Origin: `https://${host}` };
const opened = { CANEVIF_PUBLIC_ORIGIN: headers.Origin, CANEVIF_SECURE_COOKIES: '1', CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1', CANEVIF_ACTIVITY_AUDIENCE: '1' };

export function call(server, path, { method = 'GET', cookie, body, headers: more } = {}) {
  const data = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const asked = http.request(server.url + path, { method, agent: false, headers: { ...headers, 'X-Canevif-Language': 'fr', ...cookie && { Cookie: cookie },
      ...data !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }, ...more } }, async response => {
      try {
        const chunks = [];
        for await (const chunk of response) chunks.push(chunk);
        const text = Buffer.concat(chunks).toString();
        resolve({ status: response.statusCode, data: text && /json/u.test(response.headers['content-type']) ? JSON.parse(text) : undefined, cookie: response.headers['set-cookie']?.[0]?.split(';')[0], headers: response.headers });
      } catch (error) { reject(error); }
    });
    asked.once('error', reject);
    asked.end(data);
  });
}
export async function ok(answer, status = 200) {
  const { status: got, data, ...rest } = await answer;
  assert.equal(got, status, JSON.stringify(data));
  return { data, ...rest };
}
export async function person(server, name) {
  const { data, cookie } = await ok(call(server, '/api/auth/register', { method: 'POST', body: { name, email: `${randomUUID()}@example.test`, password: `Recette-${randomUUID()}` } }), 201);
  return { ...data.user, cookie, access: { cookie, headers: { 'X-Canevif-Account': data.user.id } } };
}
/** Une liaison en direct, d’un membre ou d’une visite. */
export function line(server, path, cookie, protocols = []) {
  const socket = new WebSocket(server.url.replace('http', 'ws') + path, protocols, { headers: { ...headers, Cookie: cookie } });
  const inbox = [];
  const waiting = new Set();
  socket.on('error', () => {});
  socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    for (const item of message.type === 'ops' ? message.operations.map(operation => ({ type: 'op', ...operation })) : [message]) {
      inbox.push(item);
      for (const wait of [...waiting]) if (wait.wanted(item)) { waiting.delete(wait); wait.resolve(item); }
    }
  });
  const closed = once(socket, 'close').then(([code]) => code);
  return { socket, inbox, closed,
    opened: new Promise((resolve, reject) => {
      socket.once('open', () => resolve(101));
      socket.once('unexpected-response', (asked, response) => { response.resume(); resolve(response.statusCode); asked.destroy(); });
      socket.once('error', reject);
    }),
    send: message => socket.send(JSON.stringify(message)),
    next(wanted, patience = 6000) {
      const found = inbox.find(wanted);
      if (found) return Promise.resolve(found);
      return new Promise((resolve, reject) => {
        const wait = { wanted, resolve: item => { clearTimeout(timer); resolve(item); } };
        const timer = setTimeout(() => { waiting.delete(wait); reject(new Error(`Message attendu jamais reçu : ${wanted} ; reçus : ${[...new Set(inbox.map(({ type }) => type))]}`)); }, patience);
        waiting.add(wait);
      });
    } };
}
/** `tab` : le nom que se donne l’onglet, pour retrouver sa place après une coupure. */
export async function member(server, board, cookie, tab) {
  const live = line(server, `/api/boards/${board}/live${tab ? `?page=canevif&tab=${tab}` : ''}`, cookie);
  assert.equal(await live.opened, 101);
  live.scope = (await live.next(({ type }) => type === 'snapshot')).draftScope;
  return live;
}
export const sticky = (text = 'Idée') => ({ id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 188, h: 160, text } });

/** Entre par le lien. Plusieurs pages de la même visite partagent son témoin. */
export async function enter(server, link) {
  const { cookie } = await ok(call(server, '/api/visitors/redeem', { method: 'POST', body: { token: link.token } }));
  return { cookie, linkId: link.id };
}
export async function visit(server, { cookie, linkId }) {
  // Comme la page : la liaison nomme son lien.
  const live = line(server, '/api/visitors/live', cookie, `canevif-visit.${linkId}`);
  const code = await live.opened;
  if (code !== 101) return { ...live, code };
  live.send({ type: 'join', linkId });
  const ready = await live.next(({ type }) => type === 'ready');
  const pins = { 'X-Canevif-Visit': linkId, 'X-Canevif-Visit-Scope': ready.scope };
  return { ...live, code, ready, pins };
}
export const write = (server, { cookie }, pins, body) => call(server, '/api/visitors/notes', { method: 'POST', cookie, headers: pins, body });

/** Deux pods, un tableau, son lien. `role` : ce que le lien permet. */
export async function open(t, { role = 'contribute', through, limits, ...env } = {}) {
  const base = await serviceBase(t);
  const link = through && await relay(t);
  const servers = await Promise.all([serve(t, base.address(link?.directory), 'pod-a', { limits, ...opened, ...env }), serve(t, base.address(), 'pod-b', { limits, ...opened, ...env })]);
  const owner = await person(servers[0], 'Nour');
  const { data } = await ok(call(servers[0], '/api/boards', { ...owner.access, method: 'POST', body: { name: 'Atelier' } }), 201);
  const board = data.board.id;
  return { base, link, servers, owner, board, visits: await issue(servers[0], owner, board, role) };
}
export async function issue(server, owner, board, role = 'contribute') {
  const { data } = await ok(call(server, `/api/boards/${board}/visitor-link`, { ...owner.access, method: 'POST', body: { role, durationHours: 1 } }), 201);
  return { ...data.link, token: data.token };
}
