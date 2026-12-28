/** Un atelier d’essai sur PostgreSQL, et de quoi retenir un tableau depuis une autre session de la base. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { account, connectBoard, request, startServer } from '../../product/support.mjs';
import { servedDatabase } from '../served.mjs';
import { query, relay, until } from './support.mjs';

export const nameOf = path => new URL(path).pathname.slice(1);

/** Retient les écritures de ce tableau pendant `ms`, à partir du retour ; `released` : la fin. */
export async function holdBoard(base, id, ms) {
  const done = query(base, "SELECT pg_advisory_xact_lock(4, hashtext($1)), pg_sleep($2::float8 / 1000)", [id, ms]);
  await until(async () => (await query(base, "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND classid = 4 AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())")).length);
  return { released: done };
}
export const waiting = base => until(async () => (await query(base, "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted")).length);

/** Un serveur, une personne propriétaire, une autre qui édite, deux tableaux. */
export async function workshop(t, { through } = {}) {
  const database = await servedDatabase();
  const link = through && await relay(t);
  const app = await startServer(link ? database.path.replace(/socket=[^&]+/u, `socket=${link.directory}`) : database.path);
  const lives = [];
  t.after(async () => { for (const live of lives) live.socket.terminate(); await app.close(); await database.close(); });
  const [owner, editor] = await Promise.all(['Nour', 'Luc'].map(name => account(app.url, name)));
  const call = async (person, path, method = 'GET', body) => {
    const { status, data } = await request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id } });
    assert.ok(status < 300, `${method} ${path} : ${status} ${data?.code}`);
    return data;
  };
  const board = async () => {
    const { board: { id } } = await call(owner, '/api/boards', 'POST', { name: 'Atelier' });
    await call(owner, `/api/boards/${id}/share`, 'POST', { email: editor.email, role: 'editor' });
    return id;
  };
  const base = nameOf(database.path);
  return {
    app, link, base, owner, editor, call, board,
    async join(person, id, query) {
      const live = connectBoard(app.url, id, person.cookie, query);
      lives.push(live);
      await live.open;
      const { draftScope } = await live.next(({ type }) => type === 'snapshot');
      return { ...live, scope: draftScope, write(op) { const full = { id: randomUUID(), ...op }; live.send({ type: 'op', draftScope, op: full }); return full.id; },
        answered: id => live.next(message => message.op?.id === id || message.opId === id || message.operationId === id || message.id === id, 10_000) };
    },
    hold: (id, ms) => holdBoard(base, id, ms),
    waits: () => waiting(base),
    recorded: async (person, id) => (await query(base, 'SELECT operation_id AS id FROM board_operations WHERE board_id = $1 AND user_id = $2 ORDER BY revision', [id, person.id])).map(row => row.id),
  };
}

/** La plus longue absence du fil principal pendant `work`, en millisecondes : le serveur d’essai vit dans ce processus. */
export async function longestStop(work) {
  let last = performance.now();
  let longest = 0;
  const beat = () => { const time = performance.now(); longest = Math.max(longest, time - last); last = time; };
  const timer = setInterval(beat, 5);
  try { await work(); await new Promise(resolve => setTimeout(resolve, 20)); beat(); } finally { clearInterval(timer); }
  return Math.round(longest);
}
