import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { attachNativeGridAreas } from '../../server/board-native-grid-areas.mjs';
import { portableScene } from '../../server/portable-scene.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { captureScene, copyLibraryScene, librarySceneLimits, librarySelection, repeatedLibraryScene, restoredDefaults, sceneBounds, suggestedName } from '../../src/content-library/library-scene.ts';
import { followPlacement } from '../../src/content-library/placement-history.ts';
import { fullContent, picture } from './portable-content.mjs';

const make = (type, more) => ({ id: randomUUID(), type, x: 0, y: 0, w: 160, h: 160, ...more });
const byId = objects => new Map(objects.map(object => [object.id, object]));
/** Le tracé d’une liaison suit les objets qu’elle relie. */
const settledShapes = objects => objects.map(object => {
  if (object.type !== 'connector') return object;
  const { x, y, w, h, points, ...line } = object;
  return line;
});

/** Un tableau en mémoire qui montre son contenu comme la page le reçoit. */
function boardWith(content, changes = {}) {
  const board = { objects: attachNativeGridAreas(content.objects, content.gridAreas ?? []) };
  const fields = new Map((content.tableFields ?? []).map(({ objectId, fields }) => [objectId, fields.map(field => ({ ...field,
    ...content.tableFormulas?.find(entry => entry.objectId === objectId)?.formulaFields.find(formula => formula.id === field.id) }))]));
  const rows = new Map((content.tableRowLayouts ?? []).map(({ objectId, rowLayout }) => [objectId, rowLayout]));
  const formats = entries => new Map((entries ?? []).map(({ objectId, format }) => [objectId, format]));
  const reading = {
    settled: async () => true,
    object: id => board.objects.find(object => object.id === id),
    tableFields: async id => ({ generation: 1, fields: fields.get(id) ?? null, ...(rows.has(id) && { rowLayout: rows.get(id) }) }),
    formats: () => ({ texts: formats(content.textFormats), cells: formats(content.tableTextFormats),
      tags: [...content.stickyTags ?? [], { label: 'Absente d’ici', color: '#112233' }, { label: 'Sans couleur' }],
      backgrounds: new Map([...content.textBackgrounds ?? [], { objectId: 'absent', color: '#112233' }].map(({ objectId, color }) => [objectId, color])) }),
    ...changes,
  };
  return { board, capture: (ids = board.objects.map(({ id }) => id)) =>
    captureScene(() => librarySelection(board.objects, ids, new Set()), reading) };
}

test('un contenu relevé puis copié garde chaque objet, ses liens, ses colonnes et ses textes', async () => {
  const content = fullContent();
  const { capture } = boardWith(content);
  const scene = await capture();
  const saved = portableScene(scene);
  assert.deepEqual(settledShapes(saved.objects), settledShapes(portableScene(content).objects));
  assert.equal(saved.gridAreas.length, 1);
  assert.deepEqual(scene.tableFormulas, content.tableFormulas);
  assert.deepEqual(scene.tableRowLayouts, content.tableRowLayouts);
  // Aucune autre étiquette du tableau ne part avec le contenu.
  assert.deepEqual([scene.stickyTags, saved.stickyTags], [content.stickyTags, content.stickyTags]);
  assert.deepEqual([scene.textBackgrounds, saved.textBackgrounds], [content.textBackgrounds, content.textBackgrounds]);

  const copy = copyLibraryScene(JSON.parse(JSON.stringify(scene)), { x: 5000, y: -2000 });
  const posed = portableScene(copy);
  assert.equal(posed.objects.length, content.objects.length);
  assert.equal(new Set([...posed.objects, ...content.objects].map(({ id }) => id)).size, content.objects.length * 2);
  const bounds = sceneBounds(posed.objects);
  assert.ok(Math.abs(bounds.x + bounds.w / 2 - 5000) < 1 && Math.abs(bounds.y + bounds.h / 2 + 2000) < 1);
  const texts = objects => objects.map(({ type, text }) => `${type} ${text ?? ''}`).sort();
  assert.deepEqual(texts(posed.objects), texts(content.objects));
  const before = byId(content.objects);
  const after = byId(posed.objects);
  const named = (objects, field) => [...objects.values()].filter(object => object[field])
    .map(object => `${object.type} ${object.text ?? ''} ${field} ${objects.get(object[field]).text ?? ''}`).sort();
  for (const field of ['frameParentId', 'fromId', 'toId', 'mindMapParentId', 'cardMirrorOf']) assert.deepEqual(named(after, field), named(before, field), field);
  const [{ objectId }] = copy.tableTextFormats;
  assert.equal(after.get(objectId).text, before.get(content.tableTextFormats[0].objectId).text);
  assert.equal(copy.tableFields[0].objectId, objectId);
  assert.equal(copy.tableFormulas[0].objectId, objectId);
  assert.equal(copy.tableRowLayouts[0].objectId, objectId);
  assert.deepEqual(copy.stickyTags, content.stickyTags);
  assert.deepEqual(posed.textBackgrounds, [{ objectId: posed.objects.find(({ text }) => text === 'Plan du mois').id, color: '#ffe08a' }]);
});

test('ce qui dépend du reste du tableau se détache à l’enregistrement', async () => {
  const zone = make('frame', { w: 600, h: 400 });
  const note = make('sticky', { x: 20, y: 20, frameParentId: zone.id });
  const outside = make('sticky', { x: 800, y: 0 });
  const line = make('connector', { x: 100, y: 100, w: 780, h: 0, fromId: note.id, toId: outside.id });
  const source = make('card', { text: 'Cadrer', cardStatus: 'todo' });
  const mirror = make('card', { x: 300, cardMirrorOf: source.id });
  const { capture } = boardWith({ objects: [zone, note, outside, line, source, mirror] });
  const { objects } = await capture([note.id, line.id, mirror.id]);
  assert.equal(objects.length, 3);
  const [savedNote, savedLine, savedCard] = [note, line, mirror].map(({ id }) => objects.find(object => object.id === id));
  assert.equal(savedNote.frameParentId, null);
  assert.equal(savedLine.fromId, note.id);
  assert.equal(savedLine.toId, undefined);
  assert.equal(savedCard.cardMirrorOf, undefined);
  assert.equal(savedCard.text, 'Cadrer');
  portableScene({ objects });
});

test('une zone emporte son contenu et une branche repliée la suite de la carte', () => {
  const zone = make('frame', { w: 600, h: 400 });
  const inside = make('sticky', { frameParentId: zone.id });
  const root = make('rect', { text: 'Sujet', mindMapParentId: null });
  const branch = make('rect', { text: 'Idée', mindMapParentId: root.id });
  const leaf = make('rect', { text: 'Détail', mindMapParentId: branch.id });
  const other = make('rect', { text: 'Autre idée', mindMapParentId: root.id });
  const note = make('sticky');
  const tied = make('connector', { fromId: leaf.id, toId: branch.id });
  const toNote = make('connector', { fromId: leaf.id, toId: note.id });
  const objects = [zone, inside, root, branch, leaf, other, note, tied, toNote];
  const chosen = (ids, hidden = []) => librarySelection(objects, ids, new Set(hidden)).map(({ id }) => id);
  assert.deepEqual(chosen([zone.id]), [zone.id, inside.id]);
  assert.deepEqual(chosen([branch.id]), [branch.id], 'une branche dépliée se choisit nœud par nœud');
  assert.deepEqual(chosen([branch.id], [leaf.id, tied.id, toNote.id]), [branch.id, leaf.id, tied.id]);
  assert.deepEqual(chosen([other.id], [leaf.id, tied.id, toNote.id]), [other.id]);
});

test('le nom proposé est le premier texte lu, sur une ligne', () => {
  const low = make('sticky', { x: 0, y: 300, text: 'Plus bas' });
  const right = make('sticky', { x: 400, y: 0, text: 'À droite' });
  const left = make('sticky', { x: 0, y: 0, text: '  Première\n  idée ' });
  assert.equal(suggestedName([low, right, left]), 'Première idée');
  assert.equal(suggestedName([make('sticky', { text: '   ' }), make('pen')]), '');
  const zone = make('frame', { y: 500, text: 'Rétrospective' });
  assert.equal(suggestedName([left, zone]), 'Rétrospective');
  assert.equal(suggestedName([make('image', { imageAlt: 'Schéma' })]), 'Schéma');
  assert.equal(suggestedName([make('table', { text: serializeTableText([['', 'Tâche'], ['Cadrer', '3']]) })]), 'Tâche');
  assert.equal(suggestedName([make('sticky', { text: `${'a'.repeat(79)}😀 suite` })]), 'a'.repeat(79));
  assert.ok(suggestedName([make('sticky', { text: 'é'.repeat(200) })]).length <= librarySceneLimits.name);
});

test('une copie arrive au-dessus des objets présents, dans son ordre', () => {
  const back = make('rect', { layer: -2 });
  const front = make('sticky', { layer: 1 });
  const layers = above => copyLibraryScene({ objects: [back, front], textFormats: [] }, { x: 0, y: 0 }, { above }).objects
    .sort((a, b) => a.type.localeCompare(b.type)).map(({ layer }) => layer);
  assert.deepEqual(layers(), [-2, 1]);
  assert.deepEqual(layers([]), [0, 3]);
  assert.deepEqual(layers([make('rect', { layer: 7 }), make('rect')]), [7, 10]);
});

test('rétablir garde les identifiants, sauf si une carte liée l’interdit', () => {
  const zone = randomUUID();
  const note = make('sticky', { frameParentId: zone });
  const simple = { objects: [note], textFormats: [] };
  assert.deepEqual(repeatedLibraryScene(simple), { scene: simple });
  assert.equal(repeatedLibraryScene(simple).scene, simple);
  const source = make('card', { text: 'Cadrer', cardStatus: 'todo' });
  const linked = { objects: [note, source, make('card', { x: 300, cardMirrorOf: source.id })], textFormats: [] };
  const { scene: again, copies } = repeatedLibraryScene(linked);
  assert.ok(again.objects.every(({ id }) => !byId(linked.objects).has(id)));
  assert.equal(again.objects.find(({ type }) => type === 'sticky').frameParentId, zone);
  assert.deepEqual(sceneBounds(again.objects), sceneBounds(linked.objects));
  // Chaque original désigne sa copie, pour que les gestes suivants de l’historique la visent.
  const twin = again.objects.find(({ cardMirrorOf }) => cardMirrorOf);
  assert.equal(copies.get(source.id), twin.cardMirrorOf);
  assert.deepEqual([...copies.keys()].sort(), linked.objects.map(({ id }) => id).sort());
  assert.deepEqual([...copies.values()].sort(), again.objects.map(({ id }) => id).sort());
});

test('les gestes à rétablir après un contenu le visent sous ses nouveaux identifiants, depuis son retour', () => {
  const guarded = (objectId, observedRevision) => ({ kind: 'update', objectId, patch: { rotation: 30 }, expectedFrameLayout: { w: 1, shapeRotation: { observedRevision, w: 1 } } });
  const turned = { order: 2, undo: [guarded('note', 12)], redo: [guarded('note', 11)] };
  const written = { order: 3, undo: [], redo: [], richText: { objectId: 'note', observedRevision: 12, before: { text: 'Un' }, after: { text: 'Deux' } } };
  const elsewhere = { order: 4, undo: [guarded('ailleurs', 12)], redo: [guarded('ailleurs', 11)] };
  const other = { order: 5, undo: [], redo: [], scenePlacement: { id: 'pose', scene: { objects: [{ id: 'dedans', frameParentId: 'note' }] } } };

  const same = followPlacement([turned, written, elsewhere, other], [{ id: 'note' }], 20);
  assert.deepEqual(same[0], { order: 2, undo: [guarded('note', 20)], redo: [guarded('note', 20)] });
  assert.deepEqual(same[1], { ...written, richText: { ...written.richText, observedRevision: 20 } });
  // Un geste sur autre chose garde la révision où il l’a vu ; une autre pose ne se recopie pas.
  assert.equal(same[2], elsewhere);
  assert.equal(same[3], other);

  const copied = followPlacement([turned, written, elsewhere, other], [{ id: 'copie' }], 20, new Map([['note', 'copie']]));
  assert.deepEqual(copied[0].redo, [guarded('copie', 20)]);
  assert.deepEqual(copied[1].richText, { ...written.richText, objectId: 'copie', observedRevision: 20 });
  assert.equal(copied[2], elsewhere);
  assert.equal(copied[3].scenePlacement.scene.objects[0].frameParentId, 'copie');
});

test('seules les valeurs laissées par un geste annulé sont déclarées au serveur', () => {
  const [plain, styled, gone] = [make('sticky'), make('sticky', { opacity: 0.5 }), make('sticky')];
  const current = new Map([
    [plain.id, { ...plain, layer: 0, opacity: 1, textColor: '#123456', locked: false, linkUrl: null, tags: [] }],
    [styled.id, { ...styled, opacity: 1, layer: 4 }],
  ]);
  const defaults = { layer: [0], opacity: [1], textColor: ['#29263d', '#ffffff'], tags: [[]] };
  const left = () => restoredDefaults([plain, styled, gone], id => current.get(id), (_object, field) => defaults[field] ?? [undefined]);
  assert.deepEqual(left(), [{ objectId: plain.id, fields: { layer: 0, opacity: 1, tags: [] } }]);
  // L’encre laissée dépend de ce que le texte avait sous lui à ce moment-là : chacune des valeurs possibles convient.
  current.set(plain.id, { ...current.get(plain.id), textColor: '#ffffff' });
  assert.deepEqual(left(), [{ objectId: plain.id, fields: { layer: 0, opacity: 1, textColor: '#ffffff', tags: [] } }]);
  assert.deepEqual(restoredDefaults([plain], () => plain, () => [0]), []);
});

test('l’enregistrement attend un contenu confirmé et refuse ce qui ne tiendrait pas', async () => {
  const note = make('sticky');
  const capture = (objects, changes) => boardWith({ objects }, changes).capture();
  await assert.rejects(capture([]), /n’est plus sur le tableau/u);
  await assert.rejects(capture(Array.from({ length: 201 }, () => make('sticky'))), /réunit 201 objets.*jusqu’à 200/u);
  await assert.rejects(capture([note], { settled: async () => false }), /change encore/u);
  const heavy = Array.from({ length: 12 }, () => make('image', { url: picture(740_000) }));
  await assert.rejects(capture(heavy), /6 Mo/u);

  const table = make('table', { text: serializeTableText([['Tâche', 'Jours']]) });
  const { board, capture: read } = boardWith({ objects: [table] }, { tableFields: async () => {
    board.objects = [{ ...board.objects[0], text: serializeTableText([['Tâche', `Jours ${changes += 1}`]]) }];
    return { generation: changes, fields: null };
  } });
  let changes = 0;
  await assert.rejects(read(), /change encore/u);
  assert.equal(changes, 3);
});
