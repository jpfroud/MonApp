import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocket } from 'ws';
import { createCanevifServer } from '../../server/index.mjs';

export async function temporaryDatabase() {
  // Le vrai service PostgreSQL à la place d’un fichier : tests/postgres/served.sh.
  if (process.env.CANEVIF_TEST_SERVED) return (await import('../postgres/served.mjs')).servedDatabase();
  const parent = await realpath(tmpdir());
  const directory = await realpath(await mkdtemp(join(parent, 'canevif-test-')));
  return {
    path: join(directory, 'board.sqlite'),
    async close() {
      if (dirname(directory) !== parent) throw new Error('Unexpected temporary directory');
      await rm(directory, { recursive: true, force: true, maxRetries: 3 });
    },
  };
}

/** Qui crée un salon en devient éditeur. Pour éprouver une administration sans accès, retire cette personne du salon encore vide. */
export const outsideRoom = path => space => {
  const db = new DatabaseSync(path);
  try { db.prepare('DELETE FROM private_space_members WHERE space_id = ?').run(space.id); } finally { db.close(); }
  return { ...space, role: null };
};

export async function startServer(dbPath, options = {}) {
  const app = createCanevifServer({ dbPath, authRateLimit: false, ...options });
  // Comme au démarrage du produit : les postes d’une base PostgreSQL ouvrent avant la première personne.
  await app.desksReady;
  await app.relay?.listen();
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close, drain: app.drain, server: app.server };
}

export async function request(url, path, { cookie, method = 'GET', body, headers: extraHeaders } = {}) {
  // Comme la page française, qui dit sa langue. Une demande sans langue connue : unknown-language.test.mjs.
  const headers = { 'X-Canevif-Language': 'fr', ...extraHeaders };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  return {
    status: response.status,
    data: raw ? JSON.parse(raw) : undefined,
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}

export async function account(url, name, { headers } = {}) {
  const email = `${randomUUID()}@example.test`;
  const response = await request(url, '/api/auth/register', {
    method: 'POST', headers, body: { name, email, password: `Qa-${randomUUID()}` },
  });
  if (!response.cookie || !response.data?.user) {
    throw new Error(`Account creation failed (${response.status}): ${JSON.stringify(response.data)}`);
  }
  return { ...response.data.user, cookie: response.cookie };
}

/** Le propriétaire donne le rôle d’animateur à une personne qui modifie déjà le tableau, ou le lui retire. */
export async function designate(url, boardId, owner, person, facilitator = true) {
  const { status, data } = await request(url, `/api/boards/${encodeURIComponent(boardId)}/facilitators/${encodeURIComponent(person.id)}`, {
    cookie: owner.cookie, method: 'PUT', headers: { 'X-Canevif-Account': owner.id }, body: { facilitator } });
  if (status !== 200) throw new Error(`Rôle d’animateur non enregistré : ${status} ${data?.code}`);
}

export function connectBoard(url, boardId, cookie, query = [], headers = {}) {
  const endpoint = new URL(`${url.replace(/^http/, 'ws')}/api/boards/${boardId}/live`);
  for (const [name, value] of query) endpoint.searchParams.append(name, value);
  const socket = new WebSocket(endpoint, {
    headers: { Cookie: cookie, Origin: url, ...headers },
  });
  const inbox = [];
  const events = new EventEmitter();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString());
    const messages = message.type === 'ops' ? message.operations.map((operation) => ({ type: 'op', ...operation })) : [message];
    for (const item of messages) {
      inbox.push(item);
      if (inbox.length > 300) inbox.shift();
      events.emit('message', item);
    }
  });
  const open = once(socket, 'open');
  socket.on('error', () => {});
  let ended = '';
  socket.on('close', (code, reason) => { ended = ` : liaison fermée, ${code} ${reason}`; });
  /** Prochain message reçu après cet appel. */
  const fresh = (predicate, timeout = 4000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      events.off('message', receive);
      reject(new Error(`WebSocket message timed out${ended}`));
    }, timeout);
    function receive(message) {
      if (!predicate(message)) return;
      clearTimeout(timer);
      events.off('message', receive);
      resolve(message);
    }
    events.on('message', receive);
  });
  return {
    socket,
    open,
    fresh,
    send(message) { socket.send(JSON.stringify(message)); },
    /** Un message déjà reçu convient : deux refus de suite se distinguent avec `answer`. */
    async next(predicate, timeout) { return inbox.find(predicate) ?? fresh(predicate, timeout); },
    /** Envoie une commande et attend sa réponse, un refus par défaut. */
    answer(message, predicate = ({ type }) => type === 'error') {
      const reply = fresh(predicate);
      socket.send(JSON.stringify(message));
      return reply;
    },
    async close() {
      if (socket.readyState === WebSocket.CLOSED) return;
      const closed = once(socket, 'close');
      socket.close();
      await closed;
    },
  };
}
