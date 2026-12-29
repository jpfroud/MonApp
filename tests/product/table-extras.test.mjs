import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { isTableExtra, keepTableExtras, readTableExtras, reorderTableExtras, tableExtrasMark, textHash, writeTableExtras } from '../../server/table-extras.mjs';
import { addLanes, addView, changeOptions, changeView, columnChoices, dynamicStyleOf, misfits, moveView, multiValues, numberOf, overlayView, removeView, separated, setColumnKind, shownViewName, tableViews } from '../../src/dynamic-table/dynamic-table.ts';
import { exportedTable } from '../../src/dynamic-table/exported-table.ts';
import { viewGroups, viewRows } from '../../src/dynamic-table/table-views.ts';
import { emptyTableStyle, layoutTable, readTableStyle, writeTableStyle } from '../../src/table-style.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const text = rows => `canevif/table\n${JSON.stringify(rows)}`;
const lines = [['Tâche', 'État', 'Prix', 'Sujets'], ['Salle', 'Fait', '12,5', 'a, b'], ['Traiteur', 'À faire', '1 200', 'b'], ['Affiche', '', '3', '']];
const table = (rows = lines, dynamic = { name: 'Suivi', columns: [undefined, { kind: 'choice', list: 1 }] }) => ({ id: randomUUID(), type: 'table', x: 0, y: 0, w: 960, h: 224, text: text(rows),
  points: writeTableStyle({ ...emptyTableStyle, dynamic }) });
const rowsOf = object => JSON.parse(object.text.slice('canevif/table\n'.length));
const after = (object, change) => { assert.notEqual(typeof change, 'string', String(change)); return { ...object, ...(change.rows && { text: text(change.rows) }), ...(change.style && { points: writeTableStyle(change.style) }) }; };

test('types, choix et vues se relisent, et une page 1.0.5 voit une colonne de texte', () => {
  const columns = [{ kind: 'paragraph' }, { kind: 'choice', list: 1, options: [{ name: 'Prêt', color: '#cdebc9' }] }, { kind: 'number' }, { kind: 'multi', options: [] }, { kind: 'url' }];
  const views = [{ id: 'abc', type: 'table', name: 'Été ☀', group: 1, sort: { column: 2, direction: -1 }, filters: [{ column: 0, test: 'has', value: 'é' }], hidden: [3] }];
  const points = writeTableStyle({ ...emptyTableStyle, dynamic: { name: 'Suivi', columns, views } });
  const read = readTableStyle(points).dynamic;
  assert.deepEqual([...read.columns], columns);
  assert.deepEqual(read.views, views);
  const older = readTableStyle(points.filter(point => !isTableExtra(point)));
  assert.deepEqual(older.dynamic.columns.map(column => column?.kind), [, 'choice']);
  assert.equal(readTableStyle(points).fills.size, 0, 'aucun réglage ne passe pour un fond');
});

test('un bloc abîmé s’ignore, celui d’une version plus récente reste entier', () => {
  const block = writeTableExtras({ c: [{ k: 'number' }] });
  assert.deepEqual(readTableExtras(block.slice(0, -1)), {});
  const newer = block.map((point, index) => index ? point : { ...point, y: point.y + 1 });
  const style = readTableStyle([...table().points, ...newer]);
  assert.deepEqual(writeTableStyle(style).filter(isTableExtra), newer);
});

test('une colonne neuve ne prend que ce qu’elle sait lire', () => {
  assert.deepEqual(['1 200,5', '12 €', '-3 %', '.5', 'douze', '1,234.5', ''].map(numberOf), [1200.5, 12, -3, 0.5, undefined, 1234.5, undefined]);
  assert.equal(misfits(lines, 0, 'number'), 3);
  assert.equal(misfits(lines, 2, 'number'), 0);
  assert.equal(misfits([['Lien'], ['exemple.fr'], ['deux mots']], 0, 'url'), 1);
  const typed = after(table(), setColumnKind(table(), 3, 'multi'));
  assert.deepEqual(rowsOf(typed), lines, 'changer de type ne récrit rien');
  assert.equal(separated(typed, lines, 3, 'choice'), 1);
  assert.equal(typeof setColumnKind(typed, 3, 'choice'), 'string');
  assert.deepEqual(columnChoices(lines, 3, dynamicStyleOf(typed).columns[3]), ['a', 'b']);
  assert.deepEqual(multiValues(' a,b , a,'), ['a', 'b']);
});

test('un choix s’ajoute, se renomme dans les cellules, se colore, se range et ne se retire que libre', () => {
  let object = table();
  const act = change => { object = after(object, changeOptions(object, rowsOf(object), 1, change)); };
  const names = () => dynamicStyleOf(object).columns[1].options.map(({ name }) => name);
  act({ do: 'add', name: 'Bloqué' });
  assert.deepEqual(names(), ['À faire', 'En cours', 'Fait', 'Bloqué']);
  act({ do: 'rename', name: 'Fait', to: 'Terminé' });
  assert.equal(rowsOf(object)[1][1], 'Terminé');
  act({ do: 'color', name: 'Terminé', color: '#cdebc9' });
  assert.equal(layoutTable(object, { x: 0, y: 0, width: 960, height: 224 }).cells.find(({ row, column }) => row === 1 && column === 1).fill, '#cdebc9');
  act({ do: 'move', name: 'Bloqué', step: -1 });
  act({ do: 'remove', name: 'En cours' });
  assert.deepEqual(names(), ['À faire', 'Bloqué', 'Terminé']);
  assert.match(changeOptions(object, rowsOf(object), 1, { do: 'remove', name: 'Terminé' }), /encore utilisé/u);
  assert.match(changeOptions(object, rowsOf(object), 1, { do: 'rename', name: 'Bloqué', to: 'Terminé' }), /existe déjà/u);
  let several = after(table(), setColumnKind(table(), 3, 'multi'));
  several = after(several, changeOptions(several, lines, 3, { do: 'rename', name: 'b', to: 'c' }));
  assert.deepEqual(rowsOf(several).map(row => row[3]), ['Sujets', 'a, c', 'c', '']);
  assert.match(changeOptions(several, lines, 3, { do: 'add', name: 'd, e' }), /virgule/u);
});

test('chaque vue a son nom, sa place, son tri, ses filtres et ses colonnes', () => {
  let object = after(table(), addLanes(table(), lines));
  const act = (action, ...rest) => { object = after(object, action(object, ...rest)); };
  const names = () => tableViews(dynamicStyleOf(object)).map(shownViewName);
  act(addView, 'v1', 'table');
  assert.deepEqual(names(), ['Tableau', 'Colonnes', 'Tableau 2']);
  act(changeView, 'v1', () => ({ name: 'Chers', filters: [{ column: 2, test: 'above', value: '10' }], sort: { column: 2, direction: -1 }, hidden: [3], group: 1 }));
  act(addView, 'v2', 'table', 'v1');
  act(changeView, 'v2', () => ({ filters: [] }));
  act(moveView, 'v2', -1);
  assert.deepEqual(names(), ['Tableau', 'Colonnes', 'Chers, copie', 'Chers']);
  const style = readTableStyle(object.points), view = overlayView(style.dynamic, 'v1');
  assert.deepEqual(viewRows(lines, style, view), [2, 1]);
  assert.deepEqual(viewRows(lines, style, overlayView(style.dynamic, 'v2')), [2, 1, 3]);
  assert.deepEqual(viewGroups(lines, style, view, 1).map(({ label, rows }) => [label, rows]), [['À faire', [2]], ['Fait', [1]]]);
  const drawn = exportedTable(object, new Map([[object.id, 'v1']])).marks.filter(({ kind }) => kind === 'text').map(mark => mark.text);
  assert.ok(drawn.includes('Traiteur') && !drawn.includes('Affiche') && !drawn.includes('Sujets'));
  assert.ok(dynamicStyleOf({ ...object, points: object.points.filter(point => !isTableExtra(point)) }).lanes, 'une page 1.0.5 garde « Colonnes »');
  act(removeView, 'lanes');
  act(removeView, 'v2');
  assert.deepEqual(names(), ['Tableau', 'Chers']);
  assert.equal(dynamicStyleOf(object).lanes, undefined);
});

test('les réglages suivent une colonne déplacée ou retirée', () => {
  const extras = { c: [null, { o: [['a', '']] }, { k: 'number' }], v: [{ i: 'v', t: 't', g: 1, s: [2, 1], f: [[0, 'has', 'x'], [2, 'above', '1']], h: [0, 2] }] };
  assert.deepEqual(reorderTableExtras(extras, [2, null, 1]), { c: [{ k: 'number' }, null, { o: [['a', '']] }], v: [{ i: 'v', t: 't', g: 2, s: [0, 1], f: [[0, 'above', '1']], h: [0] }] });
  const object = { ...table(), points: [...table().points, ...writeTableExtras({ c: [null, null, { k: 'number' }] })] };
  const moved = lines.map(([a, b, c, d]) => [c, a, b, d]);
  const kept = keepTableExtras({ kind: 'update', objectId: object.id, patch: { text: text(moved), points: [] } }, () => object).patch.points;
  assert.equal(readTableExtras(kept).extras.c[0].k, 'number');
  assert.equal(keepTableExtras({ kind: 'update', objectId: object.id, patch: { x: 3 } }, () => object).patch.points, undefined);
});

test('une page 1.0.5 ouverte pendant la mise à jour rend les réglages intacts', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Inès');
  const base = table(), extra = writeTableExtras({ c: [null, null, { k: 'number' }] }), object = { ...base, points: [...base.points, ...extra] };
  const { data: { board } } = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Suivi', objects: [object] } });
  async function open(params) {
    const live = connectBoard(app.url, board.id, owner.cookie, [['account', owner.id], ...params]);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    assert.equal(snapshot.tableColumns, true);
    t.after(() => live.socket.close());
    return async (patch, guards = {}) => {
      const op = { id: randomUUID(), kind: 'update', objectId: object.id, patch, ...guards };
      live.send({ type: 'op', draftScope: snapshot.draftScope, op });
      const reply = await live.next(message => message.op?.id === op.id || message.opId === op.id || message.operations?.some(entry => entry.op.id === op.id));
      assert.equal(reply.code, undefined, reply.message);
      return ((await request(app.url, `/api/boards/${board.id}`, { cookie: owner.cookie })).data.objects[0].points ?? []).filter(isTableExtra);
    };
  }
  const known = [['tableViews', '1'], ['dynamicTables', '1'], ['largeTables', '1']];
  const older = await open(known), current = await open([...known, ['tableColumns', '1']]);
  assert.deepEqual(await older({ points: base.points }), extra);
  const without = lines.map(row => row.slice(1));
  const moved = await older({ text: text(without), points: base.points }, { expectedText: object.text });
  assert.equal(readTableExtras(moved).extras.c[1].k, 'number');
  assert.deepEqual(await current({ points: base.points }), []);
});

test('un bloc mal formé ne casse ni le dessin ni l’écriture d’une page ancienne', () => {
  const hostile = writeTableExtras({ c: [7, { o: [['Fait', ['#aabbcc']], null, 'x'] }], v: [null, 3, { i: 'v', t: 't', f: [{ 0: 0 }, null, [1, 'is', {}]], s: {}, h: 'x' }] });
  const object = { ...table(), points: [...table().points, ...hostile] };
  assert.ok(layoutTable(object, { x: 0, y: 0, width: 960, height: 224 }).cells.length);
  assert.ok(exportedTable(object, new Map([[object.id, 'v']])).marks.length);
  const moved = lines.map(([a, b, c, d]) => [d, a, b, c]);
  assert.ok(keepTableExtras({ kind: 'update', objectId: object.id, patch: { text: text(moved), points: [] } }, () => object).patch.points.length);
});

test('deux colonnes vides gardent chacune la leur quand une page ancienne en nomme une', () => {
  const blank = [['', '', 'Nom'], ['', '', 'a']], object = { ...table(blank), points: writeTableExtras({ c: [{ k: 'number' }, { k: 'url' }] }) };
  const named = [['Prix', '', 'Nom'], ['', '', 'a']];
  const patch = keepTableExtras({ kind: 'update', objectId: object.id, patch: { text: text(named), points: [] } }, () => object).patch;
  assert.deepEqual(readTableExtras(patch.points).extras.c.map(column => column?.k), ['number', 'url']);
});

test('un filtre suit le choix renommé, et une colonne aux nombreuses valeurs se règle encore', () => {
  let object = after(table(), addView(table(), 'v1', 'table'));
  object = after(object, changeView(object, 'v1', () => ({ filters: [{ column: 1, test: 'is', value: 'Fait' }] })));
  object = after(object, changeOptions(object, lines, 1, { do: 'rename', name: 'Fait', to: 'Terminé' }));
  assert.equal(overlayView(dynamicStyleOf(object), 'v1').filters[0].value, 'Terminé');
  const long = 'x'.repeat(80), many = [['Sujet'], ...Array.from({ length: 60 }, (_, index) => [`Valeur ${index}`]), [long]], wide = table(many, { name: 'S', columns: [{ kind: 'choice' }] });
  const colored = after(wide, changeOptions(wide, many, 0, { do: 'color', name: 'Valeur 50', color: '#cdebc9' }));
  assert.deepEqual(dynamicStyleOf(colored).columns[0].options, [{ name: 'Valeur 50', color: '#cdebc9' }]);
  assert.equal(columnChoices(many, 0, dynamicStyleOf(colored).columns[0]).length, 61);
  assert.match(changeOptions(wide, many, 0, { do: 'color', name: long, color: '' }), /trop long/u);
});

test('un réglage calculé sur un état dépassé se refuse, un envoi rejoué passe', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Inès'), object = table();
  const { data: { board } } = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Suivi', objects: [object] } });
  const live = connectBoard(app.url, board.id, owner.cookie, [['account', owner.id], ['tableViews', '1'], ['dynamicTables', '1'], ['largeTables', '1'], ['tableColumns', '1']]);
  await live.open;
  t.after(() => live.socket.close());
  const { draftScope } = await live.next(message => message.type === 'snapshot');
  const send = async (extra, expected, id = randomUUID()) => {
    const op = { id, kind: 'update', objectId: object.id, patch: { points: [...object.points, ...extra] }, expectedTableExtras: expected };
    live.send({ type: 'op', draftScope, op });
    const reply = await live.next(message => message.op?.id === op.id || message.opId === op.id || message.operations?.some(entry => entry.op.id === op.id));
    assert.equal(JSON.stringify(reply).includes('expectedTableExtras'), false, 'la garde ne part pas chez les autres');
    return reply.code;
  };
  const start = tableExtrasMark(object.points), first = writeTableExtras({ v: [{ i: 'a', t: 't' }] }), second = writeTableExtras({ v: [{ i: 'b', t: 't' }] }), id = randomUUID();
  assert.equal(await send(first, start, id), undefined);
  assert.equal(await send(second, start), 'table_extras_changed');
  assert.equal(await send(second, tableExtrasMark(first)), undefined);
  // Réponse perdue : le même envoi revient après un autre réglage. Il est déjà enregistré, il ne se refuse ni ne se rejoue.
  assert.equal(await send(first, start, id), undefined);
  const { points } = (await request(app.url, `/api/boards/${board.id}`, { cookie: owner.cookie })).data.objects[0];
  assert.deepEqual(points.filter(isTableExtra), second);
});

test('corriger une cellule depuis une copie liée garde les mots en forme et les liens de l’original', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Inès'), send = (path, method, body, headers = {}) => request(app.url, path, { cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id, ...headers } });
  const words = (value, start) => ({ w: [[1, 0, textHash(value), [[start, start + 5, 3, '', 'https://exemple.fr/']]]] });
  const rows = [['Tâche', 'Note'], ['Voir le guide', '']], object = { ...table(rows), points: [...table(rows).points, ...writeTableExtras(words('Voir le guide', 8))] };
  const { data: { board: source } } = await send('/api/boards/import', 'POST', { name: 'Original', objects: [object] });
  const { data: { board: target } } = await send('/api/boards', 'POST', { name: 'Copie' }), id = randomUUID();
  const scope = async () => (await send(`/api/boards/${target.id}`, 'GET')).data.draftScope;
  assert.equal((await send(`/api/boards/${target.id}/synced-copies`, 'POST', { id, sourceBoardId: source.id, sourceObjectId: object.id, draftScope: await scope(), x: 0, y: 0 })).status, 201);
  const path = `/api/boards/${target.id}/synced-copies/${id}?view=table`, view = (await send(path, 'GET', undefined, { 'X-Canevif-Table-Relations': '1' })).data.table;
  const next = view.text.replace('Voir le guide', 'Voir vite le guide');
  const answer = await send(path, 'PATCH', { id: randomUUID(), draftScope: await scope(), expectedText: view.text, expectedTableFields: view.columnFields, text: next });
  assert.equal(answer.status, 200, JSON.stringify(answer.data));
  const now = (await send(`/api/boards/${source.id}`, 'GET')).data.objects[0];
  assert.equal(now.text, next);
  assert.deepEqual(readTableExtras(now.points).extras.w, words('Voir vite le guide', 13).w);
});

test('annuler ou reprendre une saisie garde le lien posé entre-temps par une autre personne', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Inès'), object = table([['Tâche'], ['Voir guide']], { name: 'S', columns: [] });
  const { data: { board } } = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Suivi', objects: [object] } });
  const open = async () => {
    const live = connectBoard(app.url, board.id, owner.cookie, [['account', owner.id], ['tableViews', '1'], ['dynamicTables', '1'], ['largeTables', '1'], ['tableColumns', '1']]);
    await live.open;
    t.after(() => live.socket.close());
    const { draftScope } = await live.next(message => message.type === 'snapshot');
    return async (patch, guards) => {
      const op = { id: randomUUID(), kind: 'update', objectId: object.id, patch, ...guards };
      live.send({ type: 'op', draftScope, op });
      const reply = await live.next(message => message.op?.id === op.id || message.opId === op.id || message.operations?.some(entry => entry.op.id === op.id));
      assert.equal(reply.code, undefined, reply.message);
      return reply.op ?? reply.operations?.find(entry => entry.op.id === op.id).op;
    };
  };
  const a = await open(), b = await open(), first = object.text, second = text([['Tâche'], ['Voir le guide']]);
  await a({ text: second }, { expectedText: first });
  const link = (value, start) => writeTableExtras({ w: [[1, 0, textHash(value), [[start, start + 5, 3, '', 'https://exemple.fr/']]]] });
  await b({ points: [...object.points, ...link('Voir le guide', 8)] });
  const undone = await a({ text: first }, { expectedText: second });
  assert.deepEqual(undone.patch.points.filter(isTableExtra), link('Voir guide', 5), 'l’auteur reçoit les mots que le serveur a fait suivre');
  const now = (await request(app.url, `/api/boards/${board.id}`, { cookie: owner.cookie })).data.objects[0];
  assert.deepEqual(readTableExtras(now.points).extras.w, readTableExtras(link('Voir guide', 5)).extras.w);
});

test('un bloc hostile ne coûte presque rien au serveur', async () => {
  const { visitorTablePatch } = await import('../../server/table-extras.mjs');
  const rows = [['A', 'B'], ...Array.from({ length: 60 }, (_, row) => [`${row}`.padEnd(1000, 'x'), ''])];
  const w = [...rows.slice(1).map(([value], row) => [row + 1, 0, textHash(value), [[0, 1, 3]]]), ...Array.from({ length: 200 }, (_, index) => [99, 0, index.toString(36), []])];
  const object = { ...table(rows, { name: 'S', columns: [] }), points: writeTableExtras({ w }) }, next = rows.map((cells, row) => row === 1 ? [cells[0], 'y'] : cells);
  visitorTablePatch({ text: text(next) }, object, () => new Error('refus'));
  const start = performance.now();
  for (let turn = 0; turn < 15; turn++) visitorTablePatch({ text: text(next) }, object, () => new Error('refus'));
  assert.ok(performance.now() - start < 1500, `${Math.round(performance.now() - start)} ms pour quinze`);
});

test('un modèle n’emporte ni nom dans un filtre ni lien dans une colonne « Personne », et une copie redirige ses liens', async () => {
  const { withoutPeople } = await import('../../server/template-scene.mjs'), { boardCopyLinks } = await import('../../server/board-copy-links.mjs');
  const rows = [['Tâche', 'Qui'], ['Salle', 'Camille Durand']], link = 'https://canevif.test/?board=source';
  const w = [[1, 0, textHash('Salle'), [[0, 5, 0, '', link]]], [1, 1, textHash('Camille Durand'), [[0, 7, 0, '', 'https://exemple.fr/camille']]]];
  const object = { ...table(rows, { name: 'S', columns: [undefined, { kind: 'person' }] }) };
  object.points = [...object.points, ...writeTableExtras({ v: [{ i: 'v', t: 't', f: [[1, 'is', 'Camille Durand'], [0, 'has', 'a']] }], w })];
  const { extras } = readTableExtras(withoutPeople(object).points);
  assert.equal(JSON.stringify(extras).match(/camille/iu), null);
  assert.deepEqual([extras.v[0].f, extras.w.length], [[[0, 'has', 'a']], 1]);
  const copied = boardCopyLinks('source', 'copie', 'https://canevif.test')(object);
  assert.equal(readTableExtras(copied.points).extras.w[0][3][0][4], 'https://canevif.test/?board=copie');
});

test('un bloc démesuré ne bloque pas un modèle, et une entrée périmée ne sert pas à un visiteur', async () => {
  const { withoutPeople } = await import('../../server/template-scene.mjs'), { knownLinkedCells, requireKnownWordLinks } = await import('../../server/table-extras.mjs');
  const huge = `{"c":[],"v":[{"i":"v","t":"t","f":[[1,"is","Camille"]],"h":[${Array.from({ length: 1000 }, () => '1e20').join(',')}]}]}`, bytes = Buffer.from(huge);
  const points = [{ x: 40_000 * 256 + 1, y: 1 + 16 * bytes.length }, ...Array.from({ length: Math.ceil(bytes.length / 3) }, (_, index) => ({ x: (40_001 + index) * 256 + 1, y: (bytes[index * 3] << 16) + ((bytes[index * 3 + 1] ?? 0) << 8) + (bytes[index * 3 + 2] ?? 0) }))];
  const object = table([['Tâche', 'Qui'], ['Salle', 'Camille']], { name: 'S', columns: [undefined, { kind: 'person' }] });
  const kept = withoutPeople({ ...object, points: [...object.points, ...points] });
  assert.equal(kept.points.some(isTableExtra), false);
  const stale = { ...table([['A'], ['Autre texte']], { name: 'S', columns: [] }), points: writeTableExtras({ w: [[1, 0, textHash('Voir'), [[0, 4, 0, '', 'https://exemple.fr/']]]] }) };
  assert.throws(() => requireKnownWordLinks(stale, () => knownLinkedCells([stale]), () => new Error('refus')), /refus/u);
});

test('un tableau intégré ne publie ni adresse sous un mot, ni vue, ni choix absent des cellules', async () => {
  const { publishedTable } = await import('../../server/table-extras.mjs'), { projectVersionEmbedFrame } = await import('../../server/version-embed-scene.mjs');
  const rows = [['Tâche', 'État'], ['Voir le guide', 'Fait']];
  const object = { ...table(rows), points: [...table(rows).points, ...writeTableExtras({ c: [null, { o: [['Fait', '#cdebc9'], ['Réservé', '']] }],
    v: [{ i: 'v', t: 't', n: 'Pour Camille', f: [[0, 'is', 'Interne']] }], w: [[1, 0, textHash('Voir le guide'), [[8, 13, 3, '#b3261e', 'https://interne.exemple/guide']]]] })] };
  for (const shown of [publishedTable(object), projectVersionEmbedFrame([{ id: 'zone', type: 'frame', x: 0, y: 0, w: 2000, h: 900, text: 'Z' }, { ...object, frameParentId: 'zone' }], 'zone').find(({ type }) => type === 'table')]) {
    const { extras } = readTableExtras(shown.points);
    assert.doesNotMatch(JSON.stringify(extras), /interne|Camille|Interne|Réservé/u);
    assert.deepEqual([extras.w, extras.v, extras.c[1].o], [[[1, 0, textHash('Voir le guide'), [[8, 13, 3, '#b3261e']]]], [], [['Fait', '#cdebc9']]]);
    assert.equal(shown.text, object.text);
  }
});

test('des choix réglés ne restent pas dans un modèle quand leur colonne désigne des personnes', async () => {
  const { withoutPeople } = await import('../../server/template-scene.mjs');
  const object = table([['Tâche', 'Qui'], ['Salle', 'Camille']], { name: 'S', columns: [undefined, { kind: 'person' }] });
  object.points = [...object.points, ...writeTableExtras({ c: [{ o: [['Urgent', '']] }, { o: [['Camille', '']] }] })];
  const { extras } = readTableExtras(withoutPeople(object).points);
  assert.deepEqual([extras.c[0].o, extras.c[1].o], [[['Urgent', '']], undefined]);
});
