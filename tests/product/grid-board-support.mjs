import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

export const ids = count => Array.from({ length: count }, (_, index) => `n${index + 1}`);
export const sticky = (id, fields = {}) => ({ id, type: 'sticky', text: `Idée ${id}`, x: 0, y: 0, w: 90, h: 70, fill: '#bde9e1', ...fields });
export const place = (after, index) => ({ after, index });

/** Tableau à trois membres, avec une grille « grille » qui tient tous les post-it donnés. */
export async function gridBoard(t, notes, { w = 470, others = [] } = {}) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, reader] = await Promise.all(['Inès', 'Sacha', 'Maël'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id, ...headers } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Grille', objects: [...notes, ...others] });
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  const path = `/api/boards/${imported.data.board.id}`;
  for (const [user, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  }
  const read = async (user = reader) => {
    const { data } = await call(user, path);
    return { ...data, byId: new Map(data.objects.map(object => [object.id, object])) };
  };
  const observed = object => ({ id: object.id, expected: { x: object.x, y: object.y, w: object.w, h: object.h, parentId: object.frameParentId ?? null } });
  async function organize(user, area, noteIds, outside = []) {
    const scene = await read(user);
    const grid = scene.byId.get('grille');
    const expected = grid ? { x: grid.x, y: grid.y, w: grid.w, h: grid.h, text: grid.text, noteIds: grid.gridArea.noteIds } : null;
    return call(user, `${path}/grid-areas`, 'POST', { id: randomUUID(), draftScope: scene.draftScope, observedRevision: scene.revision,
      areas: [{ id: 'grille', expected, next: { ...area, noteIds } }],
      notes: [...noteIds.map(id => observed(scene.byId.get(id))), ...outside.map(({ id, ...position }) => ({ ...observed(scene.byId.get(id)), outside: position }))] });
  }
  const made = await organize(owner, { x: 300, y: 100, w, text: 'Grille' }, notes.map(note => note.id));
  assert.equal(made.status, 200, JSON.stringify(made.data));

  async function open(user, features = []) {
    const live = connectBoard(app.url, imported.data.board.id, user.cookie, [['account', user.id], ...features.map(name => [name, '1'])]);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    const applied = [];
    live.socket.on('message', raw => {
      const message = JSON.parse(String(raw));
      if (message.type === 'op') applied.push(message);
      if (message.type === 'ops') applied.push(...message.operations);
    });
    // Réponse à l’opération demandée, reçue par son auteur.
    async function operate(body, { id = randomUUID() } = {}) {
      const op = { id, ...body };
      live.send({ type: 'op', draftScope: snapshot.draftScope, op });
      const reply = await live.next(message => message.op?.id === id || message.opId === id);
      return { ...reply, op };
    }
    async function batch(bodies, type = 'op-batch-area', extra) {
      const operations = bodies.map(body => ({ id: randomUUID(), ...body }));
      const command = { type, id: extra ? operations[0].id : randomUUID(), draftScope: snapshot.draftScope, operations, ...extra };
      live.send(command);
      const reply = await live.next(message => message.id === command.id && message.type === 'batch-error' || message.op?.id === operations.at(-1).id);
      return { ...reply, command };
    }
    return { ...live, snapshot, applied, operate, batch };
  }
  const scene = async () => {
    const { byId } = await read();
    const grid = byId.get('grille');
    return { grid, order: grid?.gridArea.noteIds, byId };
  };
  // La grille est exactement celle qu’on obtiendrait en rangeant ses post-it dans cet ordre.
  async function expectOrder(expected) {
    const { grid, order, byId } = await scene();
    assert.deepEqual(order, expected);
    const inside = [...byId.values()].filter(object => object.frameParentId === 'grille').map(object => object.id).sort();
    assert.deepEqual(inside, [...expected].sort());
    const { w, h, placements } = layoutGridArea(grid, expected.map(id => byId.get(id)));
    assert.deepEqual([grid.w, grid.h], [w, h]);
    assert.deepEqual(expected.map(id => ({ id, x: byId.get(id).x, y: byId.get(id).y })), placements);
  }
  return { app, owner, editor, reader, call, path, read, scene, open, organize, expectOrder };
}
