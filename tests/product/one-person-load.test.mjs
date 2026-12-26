import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { validateMindMapCreation } from '../../server/mind-map.mjs';
import { newPlanner } from '../../server/planner.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const node = (id, mindMapParentId) => ({ id, type: 'rect', x: 0, y: 0, w: 100, h: 40, text: '', mindMapParentId });

/** Un tableau rempli sans passer par le serveur : ces essais portent sur l’action suivante. */
async function board(t, objects = []) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const user = await account(app.url, 'Inès');
  const call = (path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id } });
  const { data: { board: { id } } } = await call('/api/boards', 'POST', { name: 'Charge' });
  const sql = new DatabaseSync(database.path);
  sql.exec('PRAGMA foreign_keys = OFF; BEGIN');
  const permit = sql.prepare('INSERT INTO board_grid_area_permits (board_id, object_id) VALUES (?, ?)');
  const insert = sql.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 0)');
  for (const object of objects) {
    if (object.gridArea || object.frameParentId) permit.run(id, object.id);
    insert.run(id, object.id, JSON.stringify(object));
  }
  sql.exec('DELETE FROM board_grid_area_permits; COMMIT');
  sql.close();
  const connect = async () => {
    const live = connectBoard(app.url, id, user.cookie, [['account', user.id]]);
    await live.open;
    const { draftScope } = await live.next(({ type }) => type === 'snapshot');
    const send = body => { const op = { id: randomUUID(), ...body }; live.send({ type: 'op', draftScope, op }); return op.id; };
    const answer = opId => live.next(message => message.opId === opId || message.op?.id === opId || message.operations?.some(({ op }) => op.id === opId));
    const batch = async operations => {
      const command = { type: 'op-batch-area', id: randomUUID(), draftScope, operations: operations.map(operation => ({ id: randomUUID(), ...operation })) };
      live.send(command);
      return live.next(message => message.type === 'batch-error' && message.id === command.id || message.op?.id === command.operations.at(-1).id
        || message.operations?.some(({ op }) => op.id === command.operations.at(-1).id));
    };
    return { ...live, send, answer, batch };
  };
  return { app, user, id, call, connect, objects: async () => new Map((await call(`/api/boards/${id}`)).data.objects.map(object => [object.id, object])) };
}

test('a new mind map node never climbs more than the depth a branch may have', () => {
  const chain = new Map(Array.from({ length: 5000 }, (_, index) => [`n${index}`, node(`n${index}`, index ? `n${index - 1}` : null)]));
  let reads = 0;
  const parentOf = id => { reads++; return chain.get(id)?.mindMapParentId; };
  const create = (parent, options) => validateMindMapCreation(node('neuf', parent), id => chain.get(id), { parentOf, ...options });
  create('n199');
  assert.throws(() => create('n200'), { code: 'mind_map_depth' });
  reads = 0;
  assert.throws(() => create('n4999'), { code: 'mind_map_depth' });
  assert.ok(reads <= 200, `${reads} lectures`);
  create('n4999', { restored: true });
  chain.set('n0', node('n0', 'neuf'));
  assert.throws(() => create('n4999', { restored: true }), { code: 'invalid_request' }, 'une boucle reste refusée, à toute profondeur');
});

test('a node beyond the depth is refused on the board, and a deleted one comes back where it was', async t => {
  const f = await board(t, Array.from({ length: 260 }, (_, index) => node(`n${index}`, index ? `n${index - 1}` : null)));
  const live = await f.connect();
  assert.equal((await live.answer(live.send({ kind: 'create', object: node('trop', 'n259') }))).code, 'mind_map_depth');
  assert.equal((await live.answer(live.send({ kind: 'create', object: node('bon', 'n100') }))).code, undefined);
  assert.equal((await live.answer(live.send({ kind: 'delete', objectId: 'n259' }))).code, undefined);
  assert.equal((await live.answer(live.send({ kind: 'create', object: node('n259', 'n258') }))).code, undefined, 'annuler une suppression ne perd rien');
  assert.equal((await live.answer(live.send({ kind: 'delete', objectId: 'bon' }))).code, undefined);
  assert.equal((await live.answer(live.send({ kind: 'create', object: node('bon', 'n240') }))).code, 'mind_map_depth', 'un identifiant déjà servi n’allonge pas une branche');
  const objects = await f.objects();
  assert.deepEqual([objects.has('trop'), objects.has('bon'), objects.get('n259')?.mindMapParentId], [false, false, 'n258']);
});

test('the notes of a deleted planner column settle below a stack of obstacles without trying each one', { timeout: 30_000 }, async t => {
  const { zone, columns } = newPlanner({ x: 0, y: 0 }, randomUUID);
  const [column] = columns;
  const notes = Array.from({ length: 199 }, (_, index) => ({ id: `p${index}`, type: 'sticky', text: '', x: column.x + 5, y: column.y + 60 + index, w: 1, h: 1, fill: '#bde9e1', frameParentId: column.id }));
  column.gridArea.noteIds = notes.map(({ id }) => id);
  const obstacles = Array.from({ length: 1000 }, (_, index) => ({ id: `o${index}`, type: 'rect', x: 0, y: zone.y + zone.h + 40 + index * 21, w: 2000, h: 1, text: '' }));
  const f = await board(t, [zone, ...columns, ...notes, ...obstacles]);
  const live = await f.connect();
  const started = performance.now();
  const answer = await live.batch([...notes.map(({ id, x, y }) => ({ kind: 'update', objectId: id, patch: { frameParentId: null }, expectedFrameLayout: { x, y, parentId: column.id } })),
    { kind: 'delete', objectId: column.id }]);
  assert.equal(answer.code, undefined, answer.message);
  assert.ok(performance.now() - started < 3000, 'neuf secondes avant la correction');
  const objects = await f.objects();
  const bottom = Math.max(...obstacles.map(({ y, h }) => y + h));
  assert.ok(notes.every(({ id }) => objects.get(id).y > bottom), 'rien n’est posé sur un obstacle');
});

test('one gesture moves many planners with their columns, and refuses hundreds', { timeout: 30_000 }, async t => {
  const planners = Array.from({ length: 60 }, (_, index) => newPlanner({ x: (index % 10) * 3000, y: Math.floor(index / 10) * 3000 }, randomUUID));
  const f = await board(t, planners.flatMap(({ zone, columns }) => [zone, ...columns]));
  const live = await f.connect();
  const move = list => live.batch(list.map(({ zone }) => ({ kind: 'update', objectId: zone.id, patch: { x: zone.x + 25, y: zone.y }, expectedFrameLayout: { x: zone.x, y: zone.y, parentId: null } })));
  assert.equal((await move(planners)).code, 'grid_area_limit');
  assert.equal((await move(planners.slice(0, 50))).code, undefined);
  const objects = await f.objects();
  for (const [index, { zone, columns }] of planners.entries()) {
    const by = index < 50 ? 25 : 0;
    assert.deepEqual([zone, ...columns].map(({ id }) => objects.get(id).x), [zone, ...columns].map(({ x }) => x + by));
  }
});

test('moving a full planner in a loop waits once its second is spent, and nothing sent is lost', { timeout: 30_000 }, async t => {
  const { zone, columns } = newPlanner({ x: 0, y: 0 }, randomUUID);
  const notes = columns.flatMap((column, rank) => Array.from({ length: 150 }, (_, index) => ({ id: `p${rank}-${index}`, type: 'sticky', text: '', x: column.x + 5, y: column.y + 60 + index, w: 40, h: 40, fill: '#bde9e1', frameParentId: column.id })));
  for (const column of columns) column.gridArea.noteIds = notes.filter(({ frameParentId }) => frameParentId === column.id).map(({ id }) => id);
  const f = await board(t, [zone, ...columns, ...notes]);
  const live = await f.connect();
  const sent = Array.from({ length: 12 }, (_, index) => live.send({ kind: 'update', objectId: zone.id, patch: { x: 10 + index } }));
  const codes = [];
  for (const id of sent) codes.push((await live.answer(id)).code);
  assert.equal(codes[0], undefined);
  assert.ok(codes.includes('rate_limited'), JSON.stringify(codes));
  assert.equal((await live.answer(live.send({ kind: 'update', objectId: 'p0-0', patch: { fill: '#ffffff' } }))).code, undefined, 'le reste du tableau se modifie toujours');
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal((await live.answer(live.send({ kind: 'update', objectId: zone.id, patch: { x: 500 } }))).code, undefined, 'la seconde suivante est libre');
});

test('one account keeps a bounded number of connections, and a closed one frees its place', { timeout: 30_000 }, async t => {
  const f = await board(t);
  const open = await Promise.all(Array.from({ length: 40 }, () => f.connect()));
  await assert.rejects(f.connect(), /429/u);
  await open[0].close();
  await assert.doesNotReject(async () => {
    for (let attempt = 0; ; attempt++) {
      try { return await f.connect(); } catch (error) { if (attempt === 20) throw error; await new Promise(resolve => setTimeout(resolve, 50)); }
    }
  });
});

test('comments and whole stored contents cannot be asked for in a loop', { timeout: 60_000 }, async t => {
  const f = await board(t);
  const burst = async (count, ask) => { const statuses = []; for (let index = 0; index < count; index++) statuses.push((await ask(index)).status); return statuses; };
  const comments = await burst(121, index => f.call(`/api/boards/${f.id}/comments`, 'POST', { text: `Avis ${index}` }));
  assert.deepEqual([comments.slice(0, 120).every(status => status === 201), comments[120]], [true, 429]);
  const { data: { comments: [{ id }] } } = await f.call(`/api/boards/${f.id}`);
  assert.equal((await f.call(`/api/boards/${f.id}/comments/${id}`, 'PATCH', { resolved: true })).status, 429, 'résoudre et rouvrir part aussi à tous');
  const reads = await burst(121, () => f.call(`/api/content-library/${randomUUID()}`));
  assert.deepEqual([reads[0], reads[120]], [404, 429]);
});
