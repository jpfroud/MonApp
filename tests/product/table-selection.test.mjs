import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { buildBreakoutFrameCopies } from '../../src/breakout-frame-copies.ts';
import { copyClipboardScene, readClipboardScene, readSelection, writeClipboardScene } from '../../src/clipboard.ts';
import { areaContentSelection, areaScene, prepareAreaDrag } from '../../src/frame-layout.ts';
import { selectionTables, tableLayoutsAfter } from '../../src/table-layouts.ts';

const header = 'Canevif/1\n';
const fields = ['text', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
const rowLayout = { ids: [randomUUID()], edges: [] };
const text = serializeTableText([['Tâche', 'Jours'], ['Dessiner', '3']]);
const table = { id: 'tableau', type: 'table', x: 40, y: 40, w: 300, h: 120, text };
const format = { version: 1, cells: [{ rowId: rowLayout.ids[0], columnId: fields[0].id,
  format: { basis: 'Dessiner', runs: [{ start: 0, end: 8, bold: true }] } }] };
const described = { objectId: table.id, fields, rowLayout, format };
const note = { id: 'note', type: 'sticky', x: 400, y: 40, w: 100, h: 90, text: 'Voisine' };
const ids = objects => objects.map(({ id }) => id);

function transfer(initial = []) {
  const contents = new Map(initial);
  return { setData: (type, payload) => contents.set(type, payload), getData: type => contents.get(type) ?? '' };
}
const written = payload => transfer([['text/plain', header + JSON.stringify(payload)]]);

test('la page suit les colonnes de chaque tableau au fil des opérations confirmées', () => {
  const none = new Map();
  const create = { id: 'a', kind: 'create', object: table };
  const update = { id: 'b', kind: 'update', objectId: table.id, patch: { x: 1 } };
  assert.equal(tableLayoutsAfter(none, create), none, 'Un objet sans colonne typée ne change rien.');
  assert.equal(tableLayoutsAfter(none, update), none);
  const known = tableLayoutsAfter(none, create, { generation: 4, fields, rowLayout });
  assert.deepEqual([...known], [[table.id, { objectId: table.id, fields, rowLayout }]]);
  assert.equal(none.size, 0);
  assert.equal(tableLayoutsAfter(known, update), known);
  assert.deepEqual([...tableLayoutsAfter(known, update, { generation: 4, fields: fields.toReversed() })],
    [[table.id, { objectId: table.id, fields: fields.toReversed() }]]);
  assert.equal(tableLayoutsAfter(known, update, { generation: 4, fields: null }).size, 0, 'Le tableau redevient simple.');
  assert.equal(tableLayoutsAfter(known, { id: 'c', kind: 'delete', objectId: table.id }), known, 'Rétabli aussitôt, il se copie avec ses colonnes.');
  assert.equal(tableLayoutsAfter(known, create).size, 0, 'Un tableau recréé sans colonnes n’hérite pas des anciennes.');

  assert.equal(selectionTables([note], known, new Map()), undefined);
  assert.deepEqual(selectionTables([note, table], known, new Map()), [{ objectId: table.id, fields, rowLayout }]);
  assert.deepEqual(selectionTables([table], known, new Map([[table.id, format]])), [described]);
});

test('le presse-papiers emporte les colonnes et les cellules, puis les rattache aux copies', () => {
  const frame = { id: 'grille', type: 'frame', text: 'Idées', x: 600, y: 40, w: 300 };
  const layout = layoutGridArea(frame, [note]);
  const member = { ...note, ...layout.placements[0], frameParentId: frame.id };
  const grid = { ...frame, w: layout.w, h: layout.h };
  const gridAreas = [{ objectId: frame.id, noteIds: [note.id] }];
  for (const scene of [
    { objects: [table, note], textFormats: [], tables: [described] },
    { objects: [table, grid, member], textFormats: [], tables: [described], gridAreas },
  ]) {
    const data = transfer();
    writeClipboardScene(data, scene);
    const raw = data.getData('text/plain');
    assert.deepEqual(JSON.parse(raw.slice(header.length)), { version: 4, ...scene });
    assert.deepEqual(readClipboardScene(transfer(), raw), scene);
    assert.throws(() => readSelection(data, ''), /invalide/u, 'Une page ancienne refuse au lieu de perdre les colonnes.');
    const copy = copyClipboardScene(scene, { x: 0, y: 0 });
    const copied = copy.objects.find(({ type }) => type === 'table');
    assert.notEqual(copied.id, table.id);
    assert.deepEqual(copy.tables, [{ ...described, objectId: copied.id }]);
    assert.equal(Boolean(copy.gridAreas), Boolean(scene.gridAreas));
  }
  const data = transfer();
  writeClipboardScene(data, { objects: [table], textFormats: [] });
  assert.ok(Array.isArray(JSON.parse(data.getData('text/plain').slice(header.length))), 'Un tableau simple garde l’ancien format.');
});

test('une description de tableau inexacte est refusée à la copie comme au collage', () => {
  const scene = { objects: [table, note], textFormats: [], tables: [described] };
  const wrong = [[], [described, described], [{ ...described, objectId: note.id }], [{ ...described, fields: fields.slice(1) }],
    [{ ...described, format: { ...format, cells: [{ ...format.cells[0], format: { basis: 'Autre', runs: [] } }] } }], null];
  for (const tables of wrong) {
    assert.throws(() => readClipboardScene(written({ version: 4, ...scene, tables }), header + JSON.stringify({ version: 4, ...scene, tables })));
    if (tables) assert.throws(() => writeClipboardScene(transfer(), { ...scene, tables }));
  }
  const { tables, ...plain } = scene;
  for (const payload of [{ version: 4, ...plain }, { version: 2, ...scene }, { version: 3, ...scene }, { version: 5, ...scene }, { version: 4, ...scene, surplus: 1 }]) {
    assert.throws(() => readClipboardScene(transfer(), header + JSON.stringify(payload)), /enrichie invalide/u);
  }
});

test('une grille posée dans une zone part avec elle, où que soit la zone', () => {
  const area = (id, x, y, w, h, fields = {}) => ({ id, type: 'frame', x, y, w, h, ...fields });
  const zone = area('zone', 0, 0, 1000, 800);
  const nested = area('sous-zone', 500, 100, 450, 600, { frameParentId: 'zone' });
  const grid = area('grille', 520, 150, 300, 300, { gridArea: { version: 1, noteIds: ['un'] } });
  const member = { ...note, id: 'un', x: 540, y: 170, frameParentId: 'grille' };
  const scene = [zone, nested, table, grid, member, note];
  assert.deepEqual(ids(areaContentSelection(scene, ['zone'])), ['zone', 'sous-zone', 'grille', 'un']);
  assert.deepEqual(ids(areaContentSelection(scene, ['sous-zone'])), ['sous-zone', 'grille', 'un']);
  assert.deepEqual(ids(areaContentSelection(scene, ['grille'])), ['grille', 'un']);
  assert.deepEqual(ids(areaContentSelection(scene, ['tableau', 'note'])), ['tableau', 'note']);
  assert.deepEqual(areaContentSelection(scene, []), []);
  const outside = [zone, nested, { ...grid, x: 800 }, member];
  assert.deepEqual(ids(areaContentSelection(outside, ['zone'])), ['zone', 'sous-zone'], 'Une grille qui dépasse reste.');
  const locked = [zone, { ...nested, locked: true }, { ...grid, locked: true }, member];
  assert.deepEqual(ids(areaContentSelection(locked, ['zone'])), ['zone', 'sous-zone', 'grille', 'un'], 'Verrouillée, elle se copie aussi.');
});

test('deux zones superposées gardent chacune leur grille', () => {
  const pair = (suffix, shift) => {
    const grid = { id: 'grille' + suffix, type: 'frame', x: 100 + shift, y: 100 + shift, w: 200, h: 200, gridArea: { version: 1, noteIds: ['note' + suffix] } };
    return [{ id: 'zone' + suffix, type: 'frame', x: shift, y: shift, w: 800, h: 600 }, grid,
      { ...note, id: 'note' + suffix, x: 120 + shift, y: 120 + shift, frameParentId: grid.id }];
  };
  const [zoneA, ...gridA] = pair('-a', 0);
  const [zoneB, ...gridB] = pair('-b', 28);
  // Une zone dessinée autour d’une grille vient après elle ; supprimée puis rétablie, elle passe derrière tout le reste.
  for (const scene of [[zoneA, ...gridA, zoneB, ...gridB], [...gridA, zoneA, zoneB, ...gridB], [...gridA, zoneB, ...gridB, zoneA], [...gridA, zoneA, ...gridB, zoneB]]) {
    for (const suffix of ['-a', '-b']) {
      const expected = ['zone' + suffix, 'grille' + suffix, 'note' + suffix];
      assert.deepEqual(ids(areaContentSelection(scene, ['zone' + suffix])), expected, ids(scene).join(' '));
      const { drag } = prepareAreaDrag(areaScene(scene, { carryGrids: true }), ['zone' + suffix]);
      assert.deepEqual(ids(drag.objects).sort(), [...expected].sort(), ids(scene).join(' '));
    }
  }
  // La grille de la copie a bougé dans sa zone : l’ordre départage encore.
  const moved = gridB.map(object => ({ ...object, x: object.x + 40 }));
  assert.deepEqual(ids(areaContentSelection([zoneA, ...gridA, zoneB, ...moved], ['zone-b'])), ['zone-b', 'grille-b', 'note-b']);
  assert.deepEqual(ids(areaContentSelection([zoneA, ...gridA, zoneB, ...moved], ['zone-a'])), ['zone-a', 'grille-a', 'note-a']);
});

test('les zones des groupes reçoivent des tableaux complets', () => {
  const zone = { id: 'zone', type: 'frame', x: 0, y: 0, w: 600, h: 400, text: 'Exercice' };
  const scene = [zone, { ...table, frameParentId: zone.id }];
  const { objects, tables } = buildBreakoutFrameCopies(scene, zone.id, 3, { tables: [described] });
  const copies = objects.filter(({ type }) => type === 'table');
  assert.equal(copies.length, 3);
  assert.deepEqual(tables, copies.map(({ id }) => ({ ...described, objectId: id })));
  assert.equal(Object.hasOwn(buildBreakoutFrameCopies(scene, zone.id, 2), 'tables'), false);
});
