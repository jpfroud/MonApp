import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { newPlanner, plannersOf } from '../../server/planner.mjs';
import { gridAreaPlan } from '../../src/grid-area.ts';
import { sticky } from './grid-board-support.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

// Code d’une version précédente : CANEVIF_PLANNER_PREVIOUS désigne le dossier de son dépôt extrait.
const previous = process.env.CANEVIF_PLANNER_PREVIOUS;

async function startPrevious(dbPath) {
  const { createCanevifServer } = await import(pathToFileURL(join(previous, 'server/index.mjs')));
  const app = createCanevifServer({ dbPath, authRateLimit: false });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
}

test('a planner survives a return to the previous version', { skip: !previous && 'CANEVIF_PLANNER_PREVIOUS absent', timeout: 60_000 }, async t => {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  app = await startServer(database.path);
  const owner = await account(app.url, 'Inès');
  const call = (path, method = 'GET', body) => request(app.url, path, { cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id } });
  const notes = ['p1', 'p2', 'p3'].map((id, index) => sticky(id, { x: 2000 + index * 200, w: 160, h: 160 }));
  const { data: { board } } = await call('/api/boards/import', 'POST', { name: 'Suivi', objects: notes });
  const path = `/api/boards/${board.id}`;
  const read = async () => { const { data } = await call(path); return { ...data, byId: new Map(data.objects.map(object => [object.id, object])) }; };
  const plan = async edit => {
    const { byId, revision, draftScope } = await read();
    const reply = await call(`${path}/grid-areas`, 'POST', { id: randomUUID(), draftScope, ...gridAreaPlan(byId, revision, edit(byId)) });
    assert.equal(reply.status, 200, JSON.stringify(reply.data));
  };
  const move = (id, column) => plan(byId => ({ kind: 'note', source: byId.get(id), destination: { areaId: column.id, index: 0 } }));
  const operate = async body => {
    const live = connectBoard(app.url, board.id, owner.cookie, [['account', owner.id]]);
    await live.open;
    const { draftScope } = await live.next(message => message.type === 'snapshot');
    const op = { id: randomUUID(), ...body };
    live.send({ type: 'op', draftScope, op });
    const reply = await live.next(message => message.op?.id === op.id || message.opId === op.id || message.operations?.some(entry => entry.op.id === op.id));
    assert.equal(reply.code, undefined, reply.message);
    live.socket.close();
  };

  const { zone, columns: [todo, doing, over] } = newPlanner({ x: 0, y: 1000 }, randomUUID);
  const { draftScope } = await read();
  const placed = await call(`${path}/scene-placements`, 'POST', { id: randomUUID(), draftScope, action: 'place', scene: {
    objects: [zone, todo, doing, over].map(({ gridArea, ...object }) => object), gridAreas: [todo, doing, over].map(({ id }) => ({ objectId: id, noteIds: [] })) } });
  assert.equal(placed.status, 201, JSON.stringify(placed.data));
  await move('p1', todo);
  await move('p2', todo);
  const before = await read();
  await app.close();

  // La version précédente ouvre le tableau tel quel, y range un post-it et renomme une colonne.
  app = await startPrevious(database.path);
  assert.deepEqual((await read()).objects, before.objects);
  await move('p2', doing);
  await move('p3', over);
  await operate({ kind: 'update', objectId: over.id, patch: { text: 'Livré' } });
  const copy = await call(`${path}/duplicate`, 'POST', {});
  assert.ok(copy.status < 300, JSON.stringify(copy.data));
  const meanwhile = await read();
  assert.deepEqual([zone, todo, doing, over].map(({ id }) => meanwhile.byId.get(id).points), [zone, todo, doing, over].map(({ id }) => before.byId.get(id).points));
  await app.close();

  // De retour, tout est lu, et le prochain geste remet le planificateur en ordre.
  app = await startServer(database.path);
  assert.deepEqual((await read()).objects, meanwhile.objects);
  await move('p2', over);
  const after = await read();
  const [planner] = plannersOf(after.objects);
  assert.deepEqual(planner.columns.map(({ text }) => text), ['À faire', 'En cours', 'Livré']);
  assert.deepEqual(after.byId.get('p2').tags, ['Livré'], 'l’étiquette laissée en arrière est remplacée');
  for (const column of planner.columns) {
    assert.deepEqual([column.w, column.h, column.y], [planner.columns[0].w, planner.columns[0].h, planner.columns[0].y]);
    assert.equal(layoutGridArea(column, column.gridArea.noteIds.map(id => after.byId.get(id))).h, column.h);
  }
});
