import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { account, connectBoard, request, startServer, temporaryDatabase } from '../product/support.mjs';

/** Tableau partagé avec une personne de chaque rôle, et une ancienne membre. */
export async function boardWithRoles(t, options = {}) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, { staticDir: null, ...options });
  const db = new DatabaseSync(database.path);
  const sockets = new Set();
  t.after(async () => {
    try {
      await Promise.all([...sockets].map(socket => socket.close()));
      db.close();
      await app.close();
    } finally { await database.close(); }
  });
  const names = { owner: 'Nour', editor: 'Luc', facilitator: 'Ciel', second: 'Alix', commenter: 'Sacha', viewer: 'Mina', former: 'Robin', outsider: 'Léo' };
  const people = Object.fromEntries(await Promise.all(Object.entries(names).map(async ([key, name]) => [key, await account(app.url, name)])));
  const { data: { board: { id: boardId } } } = await request(app.url, '/api/boards', {
    cookie: people.owner.cookie, method: 'POST', body: { name: 'Atelier de recette' } });
  const path = `/api/boards/${boardId}`;
  const call = (actor, suffix = '', method = 'GET', body, headers = {}) => request(app.url, `${path}${suffix}`, {
    cookie: actor?.cookie, method, body, headers: { ...(actor && { 'X-Canevif-Account': actor.id }), ...headers } });
  const share = async (person, role) => assert.equal((await call(people.owner, '/share', 'POST', { email: person.email, role })).status, 200);
  const revoke = async person => assert.equal((await call(people.owner, `/share?email=${encodeURIComponent(person.email)}`, 'DELETE')).status, 200);
  for (const key of ['editor', 'facilitator', 'second', 'former']) await share(people[key], 'editor');
  await share(people.commenter, 'commenter');
  await share(people.viewer, 'viewer');
  await revoke(people.former);
  const designate = (person, facilitator = true, actor = people.owner) => call(actor, `/facilitators/${person.id}`, 'PUT', { facilitator });

  async function open(person, capabilities = ['workshopTools', 'workshopShapeTools', 'participantTools']) {
    const live = connectBoard(app.url, boardId, person.cookie, [['account', person.id], ...capabilities.map(name => [name, '1'])]);
    sockets.add(live);
    await live.open;
    const snapshot = await live.next(frame => frame.type === 'snapshot');
    return { ...live, snapshot, scope: snapshot.draftScope,
      write(op, scope = snapshot.draftScope) {
        live.send({ type: 'op', draftScope: scope, op });
        return live.next(frame => frame.op?.id === op.id || frame.opId === op.id);
      } };
  }
  return { ...people, db, boardId, path, url: app.url, call, share, revoke, designate, open,
    scopeOf: person => db.prepare('SELECT draft_scope FROM board_draft_scopes WHERE board_id = ? AND user_id = ?').get(boardId, person.id)?.draft_scope,
    objects: async () => (await call(people.owner)).data.objects,
    async restart(factory = startServer) {
      await Promise.all([...sockets].map(socket => socket.close()));
      sockets.clear();
      await app.close();
      app = await factory(database.path, { staticDir: null, ...options });
      this.url = app.url;
    } };
}

export const boardObject = (type, fields = {}) => ({ id: randomUUID(), x: 90, y: 120, w: 200, h: 140, type, ...fields });
export const creation = (object, id = randomUUID()) => ({ id, kind: 'create', object });
