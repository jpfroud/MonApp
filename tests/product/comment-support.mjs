import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

export const at = (x, y) => ({ objectId: null, position: { x, y } });
export const placeOf = ({ objectId, position }) => position ? { objectId, position } : { objectId };

/** Un tableau que Nour possède et dessine, et que Sacha peut lire et commenter. */
export async function commentedBoard(t, objects) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const clients = [];
  t.after(async () => {
    try { await Promise.all(clients.map(client => client.close())); } finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, member] = await Promise.all(['Nour', 'Sacha'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, headers = {}) => request(app.url, path,
    { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id, ...headers } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Atelier commenté', objects });
  assert.equal(imported.status, 201, imported.data.message);
  const path = `/api/boards/${imported.data.board.id}`;
  assert.equal((await call(owner, `${path}/share`, 'POST', { email: member.email, role: 'commenter' })).status, 200);
  async function open(user) {
    const live = connectBoard(app.url, imported.data.board.id, user.cookie);
    clients.push(live);
    await live.open;
    const snapshot = await live.next(({ type }) => type === 'snapshot');
    const seen = [];
    live.socket.on('message', raw => {
      const message = JSON.parse(String(raw));
      if (message.type === 'comment' || message.type === 'op') seen.push(message);
    });
    return { live, snapshot, seen };
  }
  const drawing = await open(owner);
  const reader = await open(member);
  async function operation(fields) {
    const op = { id: randomUUID(), ...fields };
    drawing.live.send({ type: 'op', draftScope: drawing.snapshot.draftScope, op });
    const result = await drawing.live.next(message => message.type === 'op' && message.op?.id === op.id
      || (message.type === 'reject' || message.type === 'error') && (message.operationId === op.id || message.opId === op.id));
    if (result.type === 'op') await reader.live.next(message => message.type === 'op' && message.op?.id === op.id);
    return result;
  }
  async function batch(changes, type = 'op-batch-area') {
    const [id, operations] = [randomUUID(), changes.map(change => ({ id: randomUUID(), ...change }))];
    const done = message => message.type === 'op' && message.op.id === operations.at(-1).id;
    drawing.live.send({ type, id, draftScope: drawing.snapshot.draftScope, operations });
    const result = await drawing.live.next(message => done(message) || message.type === 'batch-error' && message.id === id);
    if (done(result)) await reader.live.next(done);
    return result;
  }
  const comments = async () => new Map((await call(owner, path)).data.comments.map(comment => [comment.id, comment]));
  return {
    database, owner, member, call, path, reader, operation, batch, comments,
    remove: async objectId => assert.equal((await operation({ kind: 'delete', objectId })).type, 'op'),
    restore: async object => assert.equal((await operation({ kind: 'create', object })).type, 'op'),
    async post(user, text, fields = {}) {
      const { status, data } = await call(user, `${path}/comments`, 'POST', { text, ...fields });
      assert.equal(status, 201, data.message);
      return data.comment;
    },
    change: (user, { id }, body) => call(user, `${path}/comments/${id}`, 'PATCH', body),
  };
}
