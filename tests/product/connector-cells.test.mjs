import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectionEndpoints } from '../../src/connection-line.ts';
import { connectorCells, followedCells } from '../../src/connector-cells.ts';
import { lineEndPatch } from '../../src/line-end.ts';
import { rankChange, relinkedStep } from '../../src/connector-history.ts';
import { emptyTableStyle, readTableStyle, writeTableStyle } from '../../src/table-style.ts';
import { missingRelease, publishedReleases, startRelease } from './previous-release.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const grid = (rows, columns) => Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column) => `${row}.${column}`));
const table = more => ({ id: 'grille', type: 'table', x: 0, y: 0, w: 300, h: 300, text: serializeTableText(grid(3, 3)), ...more });
const note = { id: 'note', type: 'sticky', x: 450, y: 100, w: 100, h: 100, text: 'Idée' };
const none = { x: 0, y: 0 }, ends = [none, { x: 100, y: 0 }];
/** De la note à la cellule de deuxième ligne et de troisième colonne. */
const link = more => ({ id: 'lien', type: 'connector', x: 0, y: 0, w: 100, h: 0, fromId: 'note', toId: 'grille', lineAnchors: 'outline', points: [...ends, none, none, none, { x: 3, y: 2 }], ...more });
const scene = (...objects) => new Map(objects.map(object => [object.id, object]));
const arrival = (line, grille = table()) => connectionEndpoints(line, scene(grille, note, line))[1];

test('la liaison s’arrête au bord de sa cellule, fusionnée ou tournée avec le tableau', () => {
  assert.deepEqual(arrival(link()), { x: 300, y: 150 });
  assert.deepEqual(arrival(link({ points: [...ends, none, none, none, { x: 1, y: 2 }] })), { x: 100, y: 150 });
  assert.deepEqual(arrival(link({ points: [...ends, none, { x: 0, y: -1 }, none, { x: 2, y: 3 }] })), { x: 150, y: 200 }, 'un côté choisi vaut pour la cellule');
  const merged = table({ points: writeTableStyle({ ...emptyTableStyle, merges: [{ row: 1, column: 0, rows: 1, columns: 2 }] }) });
  assert.deepEqual(arrival(link({ points: [...ends, none, none, none, { x: 2, y: 2 }] }), merged), { x: 200, y: 150 });
  const turned = arrival(link({ points: [...ends, none, none, none, { x: 2, y: 1 }] }), table({ rotation: 90, turned: true }));
  assert.deepEqual([Math.round(turned.x), Math.round(turned.y)], [300, 150], 'la première ligne d’un tableau tourné est à droite');
});

test('sans cellule, ou si elle n’existe plus, la liaison garde le tableau entier', () => {
  const whole = arrival(link({ points: ends }));
  for (const points of [[...ends, none, none, none, { x: 9, y: 9 }], [...ends, none, none], [...ends, none, none, none, { x: 1.5, y: 1 }], [...ends, none, none, none, { x: -1, y: 1 }]]) {
    assert.deepEqual(arrival(link({ points })), whole);
  }
  assert.deepEqual(connectorCells(link({ toId: 'note' })), [undefined, undefined]);
});

test('la cellule suit sa ligne et sa colonne, et disparaît avec elles', () => {
  const after = (rows, columns) => followedCells(link(), 'grille', { rows, columns });
  assert.deepEqual(after([0, null, 1, 2], [0, 1, 2]), [...ends, none, none, none, { x: 3, y: 3 }]);
  assert.deepEqual(after([0, 1, 2], [2, 0, 1]), [...ends, none, none, none, { x: 1, y: 2 }]);
  assert.deepEqual(after([0, 2], [0, 1, 2]), ends);
  assert.equal(after([0, 1, 2, null], [0, 1, 2]), undefined, 'rien à renvoyer quand la cellule reste en place');
  assert.equal(followedCells(link(), 'autre', { rows: [1, 0], columns: [0] }), undefined);
});

test('déplacer un bout garde la cellule de l’autre', () => {
  const placed = { fixed: none, end: { x: 40, y: 0 } };
  const moved = line => connectorCells({ ...line, ...lineEndPatch(line, { ...placed, edge: 'from' }) })[1];
  assert.deepEqual(moved(link()), { row: 1, column: 2 });
  assert.equal(lineEndPatch(link(), { ...placed, edge: 'to', targetId: 'note' }).points.length, 2);
  assert.deepEqual(lineEndPatch(link({ points: ends }), { ...placed, edge: 'to', targetId: 'grille', targetCell: { row: 0, column: 0 } }).points.slice(2), [none, none, none, { x: 1, y: 1 }]);
});

async function session(t, objects) {
  const database = await temporaryDatabase();
  const state = { app: await startServer(database.path), database };
  t.after(async () => { await state.app?.close(); await database.close(); });
  const owner = await account(state.app.url, 'Inès');
  const call = (path, method = 'GET', body) => request(state.app.url, path, { cookie: owner.cookie, method, body, headers: { 'X-MonApp-Account': owner.id } });
  const imported = await call('/api/boards/import', 'POST', { name: 'Lié', objects });
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  const { id } = imported.data.board;
  const read = async () => new Map((await call(`/api/boards/${id}`)).data.objects.map(object => [object.id, object]));
  const live = async (known = ['tableViews', 'dynamicTables', 'largeTables']) => {
    const connection = connectBoard(state.app.url, id, owner.cookie, [['account', owner.id], ...known.map(name => [name, '1'])]);
    await connection.open;
    const snapshot = await connection.next(message => message.type === 'snapshot');
    const { draftScope } = snapshot;
    return { snapshot, close: () => connection.socket.close(),
      async batch(operations) {
        const sent = { type: 'op-batch-area', id: randomUUID(), draftScope, operations: operations.map(operation => ({ id: randomUUID(), ...operation })) };
        connection.send(sent);
        return (await connection.next(message => message.type === 'batch-error' && message.id === sent.id || message.op?.id === sent.operations.at(-1).id)).code;
      },
      async operate(fields) {
        const op = { id: randomUUID(), ...fields };
        connection.send({ type: 'op', draftScope, op });
        return (await connection.next(message => message.op?.id === op.id || message.opId === op.id)).code;
      } };
  };
  return { state, read, live };
}
const grown = { kind: 'update', objectId: 'grille', patch: { text: serializeTableText([grid(3, 3)[0], ['', '', ''], ...grid(3, 3).slice(1)]), h: 400 }, expectedText: table().text };
const relink = cell => ({ kind: 'update', objectId: 'lien', patch: { x: 0, y: 0, points: [...ends, none, none, none, cell] }, expectedFrameLayout: { x: 0, y: 0, parentId: null } });

test('le serveur reçoit la cellule avec le tableau, même d’une liaison verrouillée, et rien d’autre par ce chemin', async t => {
  const { read, live } = await session(t, [table(), note, link({ locked: true }), link({ id: 'ailleurs', toId: undefined })]);
  const page = await live();
  assert.equal(page.snapshot.connectorCells, true);
  const below = { x: 3, y: 3 };
  assert.equal(await page.batch([grown, { ...relink(below), objectId: 'ailleurs' }]), 'invalid_request', 'une liaison étrangère au tableau');
  assert.equal(await page.batch([grown, { ...relink(below), patch: { x: 0, y: 0, points: [none, { x: 500, y: 9 }, none, none, none, below] } }]), 'invalid_request', 'un bout déplacé');
  assert.equal(await page.batch([grown, { ...relink(below), patch: { x: 0, y: 0, points: [...ends, none, none, none, below], color: '#ff0000' } }]), 'invalid_request', 'une couleur');
  assert.equal((await read()).get('grille').h, 300);
  assert.equal(await page.batch([grown, relink(below)]), undefined);
  assert.deepEqual((await read()).get('lien').points[5], below);
  page.close();
});

test('une liaison verrouillée ne change de cellule ni sans changement du tableau, ni dans un autre tableau', async t => {
  const other = table({ id: 'autre', x: 600 });
  const { read, live } = await session(t, [table(), other, link({ locked: true, fromId: 'autre', points: [...ends, none, none, { x: 1, y: 1 }, { x: 3, y: 2 }] })]);
  const page = await live();
  const cells = (from, to) => ({ ...relink(to), patch: { x: 0, y: 0, points: [...ends, none, none, from, to] } });
  const same = { x: 1, y: 1 };
  assert.equal(await page.batch([{ kind: 'update', objectId: 'grille', patch: { x: 0 } }, cells(same, { x: 2, y: 2 })]), 'object_locked');
  assert.equal(await page.batch([{ kind: 'update', objectId: 'grille', patch: { text: table().text }, expectedText: table().text }, cells(same, { x: 2, y: 2 })]), 'object_locked');
  assert.equal(await page.batch([grown, cells({ x: 2, y: 2 }, { x: 3, y: 3 })]), 'invalid_request');
  assert.equal(await page.batch([grown, cells(same, { x: 3, y: 3 })]), undefined);
  assert.deepEqual((await read()).get('lien').points.slice(4), [same, { x: 3, y: 3 }]);
  page.close();
});

test('un lot venu d’une page ancienne garde les réglages d’un tableau dynamique et n’écrit pas dans un grand tableau', async t => {
  const dynamic = { ...emptyTableStyle, dynamic: { name: 'Équipe', columns: [undefined, { kind: 'choice', list: 1 }] } };
  const big = table({ id: 'grand', x: 2000, text: serializeTableText(grid(30, 2)) });
  const { read, live } = await session(t, [table({ points: writeTableStyle(dynamic) }), big, note]);
  const page = await live([]);
  const aside = { kind: 'update', objectId: 'note', patch: { x: 460 }, expectedFrameLayout: { x: 450, y: 100, parentId: null } };
  assert.equal(await page.batch([{ ...grown, patch: { ...grown.patch, points: [] } }, aside]), undefined);
  const { name, columns } = readTableStyle((await read()).get('grille').points).dynamic;
  assert.deepEqual([name, columns[1]], ['Équipe', { kind: 'choice', list: 1 }]);
  assert.equal(await page.batch([{ kind: 'update', objectId: 'grand', patch: { points: [], h: 500 } }, { ...aside, expectedFrameLayout: { x: 460, y: 100, parentId: null } }]), 'page_outdated');
  page.close();
});

test('un post-it étiqueté pendant le geste n’est pas retiré avec son texte', async t => {
  const { read, live } = await session(t, [table(), { ...note, tags: ['urgent'] }]);
  const page = await live();
  assert.equal(await page.batch([grown, { kind: 'delete', objectId: 'note', expectedText: 'Idée' }]), 'note_not_plain');
  assert.equal((await read()).size, 2);
  page.close();
});

test('annuler un changement de lignes suit les liaisons telles qu’elles sont', () => {
  const order = { rows: [0, 1, null, 2], columns: [0, 1, 2] }, ranks = rankChange('grille', order, grid(3, 3));
  assert.deepEqual(ranks.undo.rows, [0, 1, 3]);
  const at = (x, y) => [...ends, none, none, none, { x, y }];
  const step = points => ({ kind: 'update', objectId: 'lien', patch: { x: 0, y: 0, points }, expectedFrameLayout: { x: 0, y: 0, parentId: null } });
  const write = { kind: 'update', objectId: 'grille', patch: { text: table().text } };
  const undo = (...objects) => relinkedStep([write, step(at(3, 3))], [grown, step(at(3, 4))], ranks, 'undo', scene(table(), ...objects));
  assert.deepEqual(undo(link({ points: at(3, 4) })), [write, step(at(3, 3))]);
  assert.deepEqual(undo(), [write], 'supprimée depuis');
  const moved = [none, { x: 700, y: 9 }, none, none, none, { x: 1, y: 4 }];
  assert.deepEqual(undo(link({ x: 5, points: moved }))[1], { ...step([...moved.slice(0, 5), { x: 1, y: 3 }]), patch: { x: 5, y: 0, points: [...moved.slice(0, 5), { x: 1, y: 3 }] }, expectedFrameLayout: { x: 5, y: 0, parentId: null } }, 'déplacée depuis');
  assert.deepEqual(undo(link({ points: at(1, 1) })), [write], 'elle vise une ligne qui ne bouge pas');
  assert.deepEqual(undo(link({ points: at(3, 4) }), link({ id: 'neuve', points: at(2, 4) }))[2].patch.points[5], { x: 2, y: 3 }, 'arrivée depuis');
});

for (const release of publishedReleases) test(`une liaison vers une cellule traverse un retour à ${release}`, { skip: missingRelease(release), timeout: 60_000 }, async t => {
  const { state, read, live } = await session(t, [table(), note, link()]);
  await state.app.close();
  state.app = await startRelease(release, state.database.path);
  const page = await live();
  assert.deepEqual(page.snapshot.objects.find(({ id }) => id === 'lien').points, link().points);
  // Déplacer le tableau, écrire sur la liaison : ses points restent.
  for (const [objectId, patch] of [['grille', { x: 80 }], ['lien', { text: 'Suit' }], ['lien', { color: '#ff0000' }]]) assert.equal(await page.operate({ kind: 'update', objectId, patch }), undefined);
  assert.deepEqual((await read()).get('lien').points, link().points);
  page.close();
  await state.app.close();
  state.app = await startServer(state.database.path);
  const objects = await read();
  assert.deepEqual(connectionEndpoints(objects.get('lien'), objects)[1], { x: 380, y: 150 });
});
