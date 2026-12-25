/** Une base lente : la limite d’une personne y vaut autant que sur une base rapide. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { newPlanner } from '../../../server/planner.mjs';
import { account, connectBoard, request, startServer } from '../../product/support.mjs';
import { query, serviceBase } from './support.mjs';

for (const [title, seconds, busy] of [['writes that outlast their second', 0.6, false], ['a moving pointer, during writes longer than a second,', 2.2, true]]) test(`${title} do not renew the credit of the person who sent them`, { timeout: 60_000 }, async t => {
  const base = await serviceBase(t);
  const app = await startServer(base.address());
  t.after(() => app.close());
  const user = await account(app.url, 'Inès');
  const { data: { board: { id } } } = await request(app.url, '/api/boards', { cookie: user.cookie, method: 'POST', body: { name: 'Charge' }, headers: { 'X-Canevif-Account': user.id } });
  const { zone, columns } = newPlanner({ x: 0, y: 0 }, randomUUID);
  const notes = columns.flatMap((column, rank) => Array.from({ length: 150 }, (_, index) => ({ id: `p${rank}-${index}`, type: 'sticky', text: '', x: column.x + 5, y: column.y + 60 + index, w: 40, h: 40, fill: '#bde9e1', frameParentId: column.id })));
  for (const column of columns) column.gridArea.noteIds = notes.filter(({ frameParentId }) => frameParentId === column.id).map(({ id: note }) => note);
  // Un seul envoi, donc une seule transaction : un permis n’y survit pas.
  const items = `json_array_elements($objets$${JSON.stringify([zone, ...columns, ...notes])}$objets$::json)`;
  await query(base.name, `INSERT INTO board_grid_area_permits (board_id, object_id) SELECT '${id}', value ->> 'id' FROM ${items};
    INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) SELECT '${id}', value ->> 'id', value::text, 0, 0 FROM ${items};
    DELETE FROM board_grid_area_permits`);
  const live = connectBoard(app.url, id, user.cookie, [['account', user.id]]);
  await live.open;
  const { draftScope } = await live.next(({ type }) => type === 'snapshot');
  // Chaque geste dure plus d’une demi-seconde : trois gestes débordent largement la leur.
  await query(base.name, `CREATE FUNCTION public.lenteur() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN PERFORM pg_sleep(${seconds}); RETURN NULL; END'`);
  await query(base.name, 'CREATE TRIGGER lenteur AFTER UPDATE ON boards FOR EACH STATEMENT EXECUTE FUNCTION public.lenteur()');
  const move = x => { const op = { id: randomUUID(), kind: 'update', objectId: zone.id, patch: { x } }; live.send({ type: 'op', draftScope, op }); return op.id; };
  // La base dort déjà 2,2 s par geste : à côté d’un autre fichier, sur deux cœurs, la réponse en prend 3,6. Les 4 s ordinaires ne laissaient pas de marge.
  const answer = id => live.next(message => message.opId === id || message.op?.id === id || message.operations?.some(({ op }) => op.id === id), 20_000);
  const pointer = busy && setInterval(() => live.send({ type: 'presence', x: 1, y: 1 }), 100);
  t.after(() => clearInterval(pointer));
  const codes = [];
  // Envoyés ensemble, les gestes retiennent derrière eux les autres messages : le pointeur n’arrive qu’entre des gestes un par un.
  if (busy) for (let index = 0; index < 8; index += 1) codes.push((await answer(move(10 + index))).code);
  else for (const sent of Array.from({ length: 8 }, (_, index) => move(10 + index))) codes.push((await answer(sent)).code);
  assert.deepEqual(codes, [undefined, undefined, undefined, ...Array(5).fill('rate_limited')]);
  clearInterval(pointer);
  await pause(1100);
  assert.equal((await answer(move(500))).code, undefined, 'une seconde de repos rend le crédit');
});
