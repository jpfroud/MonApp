import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { areaBatchOperations } from '../../server/area-batch.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) { if (specifier.startsWith('.') && !/\.\w+$/u.test(specifier)) return next(`${specifier}.ts`, context); throw error; }
} });
const { landingOnTables } = await import('../../src/table-contents.ts');
const { areaScene, prepareAreaDrag, resolveAreaDrag } = await import('../../src/frame-layout.ts');

const text = rows => `monapp-table/1\n${JSON.stringify(rows)}`;
const grid = (columns, rows) => Array.from({ length: rows }, () => Array.from({ length: columns }, () => ''));
const table = (id, x, y, columns = 3, rows = 3, fields = {}) => ({ id, type: 'table', x, y, w: columns * 200, h: rows * 100, text: text(grid(columns, rows)), ...fields });
const note = (id, x, y, fields = {}) => ({ id, type: 'sticky', x, y, w: 80, h: 80, text: id, ...fields });
const area = (id, x, y, w, h, fields = {}) => ({ id, type: 'frame', x, y, w, h, text: id, ...fields });
const drag = (objects, ids, options) => {
  const prepared = prepareAreaDrag(areaScene(objects, options), ids);
  assert.equal(prepared.ok, true, prepared.error?.message);
  return prepared.drag;
};
const moving = (...args) => drag(...args).objects.map(({ id }) => id);

test('un tableau emporte ce dont le centre est sur lui et qui se dessine après lui', () => {
  const objects = [note('sous', 10, 10), table('t', 0, 0), note('dedans', 10, 10), note('bord', 570, 10), note('dehors', 565, 110), note('loin', 900, 0),
    area('zone', 100, 100, 50, 50), { id: 'lien', type: 'connector', x: 10, y: 10, w: 50, h: 50, fromId: 'dedans', toId: 'loin' }, note('fixe', 210, 10, { locked: true })];
  assert.deepEqual(moving(objects, ['t']), ['t', 'dedans']);
  assert.deepEqual(moving(objects, ['t'], { lockedContent: true, tableContent: true }), ['t', 'dedans', 'fixe']);
  assert.deepEqual(moving(objects, ['dedans']), ['dedans'], 'l’objet glissé seul sort du tableau');
  assert.deepEqual(moving(objects.map(object => object.id === 't' ? { ...object, layer: 5 } : object), ['t']), ['t']);
});

test('entre deux tableaux superposés, l’objet suit celui du dessus, qui suit l’autre', () => {
  const objects = [table('grand', 0, 0, 5, 5), table('petit', 50, 50, 1, 1), note('n', 100, 60)];
  assert.deepEqual(moving(objects, ['petit']), ['petit', 'n']);
  assert.deepEqual(moving(objects, ['grand']), ['grand', 'petit', 'n']);
});

test('un groupe suit le tableau d’un bloc, d’après son centre', () => {
  const objects = [table('t', 0, 0), note('a', 10, 10, { groupId: 'g' }), note('b', 500, 10, { groupId: 'g' }), note('c', 500, 200, { groupId: 'h' }), note('d', 900, 200, { groupId: 'h' })];
  assert.deepEqual(moving(objects, ['t']), ['t', 'a', 'b']);
});

test('un objet lâché sur un tableau passe devant lui, d’un bloc avec son groupe ; le reste garde son niveau', () => {
  const objects = [note('ancien', 900, 0), note('a', 900, 200, { groupId: 'g' }), note('b', 1000, 200, { groupId: 'g', layer: 2 }), area('zone', 2000, 0, 90, 90),
    table('t', 0, 0, 3, 3, { layer: 3 }), table('u', 0, 1000), note('récent', 900, 400, { layer: 4 })];
  const land = places => {
    const { landings, layers } = landingOnTables(areaScene(objects), new Map(Object.entries(places)));
    return [landings.map(landing => landing.table.id), Object.fromEntries(layers)];
  };
  assert.deepEqual(land({ ancien: { x: 10, y: 10 } }), [['t'], { ancien: 4 }]);
  assert.deepEqual(land({ ancien: { x: 10 } }), [['t'], { ancien: 4 }], 'une seule valeur changée');
  assert.deepEqual(land({ a: { x: 10, y: 10 }, b: { x: 110, y: 10 } }), [['t'], { a: 4, b: 6 }], 'le groupe garde son ordre');
  assert.deepEqual(land({ récent: { x: 10, y: 10 } }), [['t'], {}], 'déjà devant');
  assert.deepEqual(land({ ancien: { x: 700, y: 10 } }), [[], {}]);
  assert.deepEqual(land({ zone: { x: 10, y: 10 }, u: { x: 10, y: 10 } }), [[], {}], 'ni une zone ni un tableau');
  assert.deepEqual(land({ ancien: { x: 10, y: 10 }, t: { x: 0, y: 0 } }), [[], {}], 'emporté avec son tableau');
});

test('ce qu’une zone ou un tableau emporte garde son niveau ; une liaison entre deux objets posés monte avec eux', () => {
  const objects = [area('zone', 900, 0, 200, 200), note('dedans', 950, 50, { frameParentId: 'zone' }), table('petit', 900, 1000, 2, 2), note('posé', 910, 1010),
    note('a', 900, 600), note('b', 1000, 600), { ...note('lien', 900, 600), type: 'connector', fromId: 'a', toId: 'b' }, table('grand', 0, 0, 5, 5, { layer: 2 })];
  const layers = places => Object.fromEntries(landingOnTables(areaScene(objects), new Map(Object.entries(places))).layers);
  assert.deepEqual(layers({ zone: { x: 0, y: 0 }, dedans: { x: 50, y: 50 } }), {});
  assert.deepEqual(layers({ petit: { x: 0, y: 0 }, posé: { x: 10, y: 10 } }), {});
  assert.deepEqual(layers({ a: { x: 10, y: 10 }, b: { x: 110, y: 10 } }), { a: 3, b: 3, lien: 3 });
  assert.deepEqual(layers({ a: { x: 10, y: 10 } }), { a: 3 });
});

test('le contenu entre avec le tableau dans la zone, et la zone déplacée emporte tout', () => {
  const objects = [area('zone', 1000, 0, 800, 600), table('t', 0, 0), note('n', 10, 10), note('f', 210, 10, { locked: true }), note('déborde', -30, 10)];
  const options = { lockedContent: true, tableContent: true };
  const drop = resolveAreaDrag(drag(objects, ['t'], options), 1000, 0);
  assert.deepEqual(Object.fromEntries(drop.parents), { t: 'zone', n: 'zone', f: 'zone' });
  assert.deepEqual([...drop.takenIds].sort(), ['f', 'n', 't']);
  const placed = objects.map(object => object.id === 'zone' ? object : { ...object, x: object.x + 1000, ...(drop.parents.has(object.id) && { frameParentId: 'zone' }) });
  assert.deepEqual(moving(placed, ['zone'], options), ['zone', 't', 'n', 'f', 'déborde']);
  assert.deepEqual(resolveAreaDrag(drag(placed, ['zone'], options), 50, 0).parents.size, 0);
});

async function board(t, objects) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Inès');
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Tableau garni', objects } });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const live = connectBoard(app.url, id, owner.cookie);
  await live.open;
  const { draftScope, tableContents } = await live.next(message => message.type === 'snapshot');
  assert.equal(tableContents, true);
  const scene = async () => new Map((await request(app.url, `/api/boards/${id}`, { cookie: owner.cookie })).data.objects.map(object => [object.id, object]));
  async function send(operations) {
    const sent = { type: 'op-batch-area', id: randomUUID(), draftScope, operations };
    live.send(sent);
    const reply = await live.next(message => message.type === 'batch-error' && message.id === sent.id || message.op?.id === operations.at(-1).id);
    return { code: reply.code, scene: await scene() };
  }
  return { send, scene };
}
const place = (object, patch) => ({ id: randomUUID(), kind: 'update', objectId: object.id, patch,
  expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null } });
const write = (object, patch) => ({ id: randomUUID(), kind: 'update', objectId: object.id, patch, ...(patch.text && { expectedText: object.text }) });

test('un objet verrouillé ne bouge qu’avec son tableau, du même pas', async t => {
  const [grille, fixe, voisin] = [table('t', 0, 0), note('fixe', 10, 10, { locked: true }), note('voisin', 900, 10, { locked: true })];
  const { send } = await board(t, [grille, fixe, voisin]);
  const slide = place(grille, { x: 40, y: 50 });
  assert.equal((await send([slide, place(fixe, { x: 60, y: 60 })])).code, 'object_locked');
  assert.equal((await send([place(grille, { x: 40, y: 50 }), place(voisin, { x: 940, y: 60 })])).code, 'object_locked');
  const moved = await send([place(grille, { x: 40, y: 50 }), place(fixe, { x: 50, y: 60 })]);
  assert.equal(moved.code, undefined);
  assert.deepEqual([moved.scene.get('t').x, moved.scene.get('fixe').x, moved.scene.get('fixe').y, moved.scene.get('fixe').locked], [40, 50, 60, true]);
});

test('une ligne change avec les objets posés dessus, en un seul lot', async t => {
  const [grille, fixe, bas] = [table('t', 0, 0), note('fixe', 10, 110, { locked: true }), note('bas', 10, 210)];
  const loin = note('loin', 1500, 0, { locked: true });
  const { send } = await board(t, [grille, fixe, bas, loin, area('zone', 2000, 0, 100, 100)]);
  const taller = { text: text(grid(3, 4)), h: 400 };
  const grown = await send([write(grille, taller), place(fixe, { x: 10, y: 210 }), place(bas, { x: 10, y: 310 })]);
  assert.equal(grown.code, undefined);
  assert.deepEqual([grown.scene.get('t').h, grown.scene.get('fixe').y, grown.scene.get('bas').y], [400, 210, 310]);
  const now = id => grown.scene.get(id);
  assert.equal((await send([write(now('t'), { text: now('t').text, h: 300 }), place(loin, { x: 1600, y: 0 })])).code, 'object_locked');
  // Réécrire la même taille n’ouvre pas la porte à un objet verrouillé.
  assert.equal((await send([write(now('t'), { h: 400 }), place(now('fixe'), { x: 9000, y: 210 })])).code, 'object_locked');
  assert.equal((await send([write(now('t'), { h: 420 }), place(now('fixe'), { x: 9000, y: 210 })])).code, 'object_locked');
  const removal = [write(now('t'), { text: text(grid(3, 3)), h: 300 }), { id: randomUUID(), kind: 'delete', objectId: 'bas' }];
  assert.equal((await send([removal[0], { id: randomUUID(), kind: 'delete', objectId: 'fixe' }])).code, 'object_locked');
  const removed = await send(removal.map(operation => ({ ...operation, id: randomUUID() })));
  assert.equal(removed.code, undefined);
  assert.deepEqual([removed.scene.has('bas'), removed.scene.get('t').h], [false, 300]);
  const back = await send([write(removed.scene.get('t'), { text: text(grid(3, 4)), h: 400 }), { id: randomUUID(), kind: 'create', object: note('bas', 10, 310) }]);
  assert.deepEqual([back.code, back.scene.get('bas').y], [undefined, 310]);
  assert.ok((await send([write({ id: 'bas', text: 'bas' }, { x: 5 }), place(back.scene.get('t'), { x: 5 })])).code, 'seul un tableau s’écrit ainsi');
  assert.ok((await send([write(back.scene.get('t'), { x: 5 }), { id: randomUUID(), kind: 'delete', objectId: 'zone' }])).code);
});

test('sans tableau, une action de zone garde ses règles', () => {
  const loose = note('n', 0, 0);
  assert.throws(() => areaBatchOperations([place(loose, { x: 5, opacity: 0 }), place(note('m', 0, 0), { x: 5 })]));
  assert.throws(() => areaBatchOperations([write(table('t', 0, 0), { x: 5 }), write(table('u', 0, 0), { x: 5 })]));
  assert.throws(() => areaBatchOperations([write(table('t', 0, 0), { locked: true }), place(loose, { x: 5 })]));
});
