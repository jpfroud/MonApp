import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareExternalBoardPaste } from '../../src/external-board-paste.ts';
import { followCopies } from '../../src/history-copies.ts';
import { pasteForms, pasteUntouched, placePastedForm } from '../../src/paste-change.ts';
import { pasteChangeLost, withoutLostForms } from '../../src/paste-history.ts';
import { selectionCornerPlace } from '../../src/selection-corner.ts';

const note = { id: 'note', type: 'sticky', text: 'Une idée', color: '#fff1a5', x: 0, y: 0, w: 160, h: 160 };
const labels = plan => pasteForms(plan).map(({ label }) => label);

test('the button offers the forms of the paste window, without the table, and says why one does not fit', () => {
  assert.deepEqual(labels(prepareExternalBoardPaste('Une\nDeux')), ['Un seul paragraphe', 'Plusieurs post-it', 'Plusieurs paragraphes']);
  assert.deepEqual(labels(prepareExternalBoardPaste('A\tB\nC\tD')),
    ['Un seul paragraphe', 'Plusieurs post-it', 'Un post-it par cellule', 'Plusieurs paragraphes']);

  const crowded = pasteForms(prepareExternalBoardPaste(Array.from({ length: 101 }, (_, index) => `Ligne ${index}`).join('\n')));
  const notes = crowded.find(({ kind }) => kind === 'row-notes');
  assert.equal(notes.mode, undefined);
  assert.match(notes.label, /^Plusieurs post-it \(.+\)$/);
  assert.equal(crowded.find(({ kind }) => kind === 'block').mode.kind, 'block');
});

test('moving a paste keeps it changeable; any other edit does not', () => {
  assert.equal(pasteUntouched(note, { ...note, x: 480, y: -96, frameParentId: 'zone' }), true);
  assert.equal(pasteUntouched(note, { ...note, locked: false, frameParentId: null }), true);
  for (const patch of [{ text: 'Une autre idée' }, { color: '#ffffff' }, { fontSize: 18 }, { bold: true }, { w: 200 }, { h: 200 },
    { locked: true }, { groupId: 'groupe' }, { rotation: 10 }]) {
    assert.equal(pasteUntouched(note, { ...note, ...patch }), false, JSON.stringify(patch));
  }
  assert.equal(pasteUntouched(note, undefined), false);
  const paragraph = { id: 'texte', type: 'text', text: 'Une idée', x: 0, y: 0, w: 320, h: 36 };
  assert.equal(pasteUntouched(paragraph, { ...paragraph, h: 64 }), true);
  assert.equal(pasteUntouched(paragraph, { ...paragraph, w: 400 }), false);
});

test('a style set then undone keeps the paste changeable, though the undo writes its default in full', () => {
  const written = { fill: '#fff1a5', fontWeight: 'normal', strokeWidth: 1, textAlign: 'center', tags: [], fontSize: null };
  const undone = field => written[field];
  assert.equal(pasteUntouched(note, { ...note, ...written }, undone), true);
  assert.equal(pasteUntouched(note, { ...note, ...written }), false);
  for (const patch of [{ fill: '#c9d3e1' }, { fontWeight: 'bold' }, { tags: ['À revoir'] }, { text: 'normal' }]) {
    assert.equal(pasteUntouched(note, { ...note, ...written, ...patch }, undone), false, JSON.stringify(patch));
  }
  const { color, ...bare } = note;
  assert.equal(pasteUntouched(note, bare, undone), false, color);
});

test('a change of form that cannot be played back takes along the earlier steps about the lost form, and nothing else', () => {
  const create = id => ({ kind: 'create', object: { id } });
  const remove = objectId => ({ kind: 'delete', objectId });
  const laid = (...ids) => ({ undo: ids.map(remove), redo: ids.map(create) });
  const moved = (...ids) => ({ undo: ids.map(objectId => ({ kind: 'update', objectId, patch: { x: 0 } })), redo: [] });
  const changed = (from, to) => ({ pasteChange: {}, undo: [...to.map(remove), ...from.map(create)], redo: [...from.map(remove), ...to.map(create)] });
  const [paragraphs, notes, block] = [['p1', 'p2'], ['n1', 'n2'], ['b']];
  const [mark, paste, slide, first, shift, second, later] = [laid('repère'), laid(...paragraphs), moved(...paragraphs),
    changed(paragraphs, notes), moved(...notes), changed(notes, block), moved('repère')];
  const history = [mark, paste, slide, first, shift, second, later];
  assert.deepEqual(withoutLostForms(history, 'undo', second), [mark, later]);
  assert.deepEqual(withoutLostForms(history, 'undo', first), [mark, shift, second, later]);
  assert.deepEqual(withoutLostForms(history, 'undo'), [mark, later]);
  assert.deepEqual(withoutLostForms([mark, paste, later], 'undo'), [mark, paste, later]);
  // À rétablir, la prochaine étape est la dernière de la liste : la suite d’une forme perdue l’est aussi.
  assert.deepEqual(withoutLostForms([later, moved('b'), second, first], 'redo', first), [later]);
  assert.deepEqual(withoutLostForms([later, laid('b2'), moved('b'), second], 'redo', second), [later, laid('b2')]);
});

test('only a refusal that can end keeps the step', () => {
  for (const code of ['paste_change_private_workshop', 'workshop_tool_restricted', 'forbidden', undefined]) assert.equal(pasteChangeLost(code), false, code);
  for (const code of ['paste_form_changed', 'object_locked', 'object_replaced', 'rich_cell_edit_required', 'grid_area_managed', 'invalid_request']) {
    assert.equal(pasteChangeLost(code), true, code);
  }
});

test('the new form takes the top left corner of the objects it replaces', () => {
  const plan = prepareExternalBoardPaste('Une\nDeux\nTrois');
  const current = [{ ...note, id: 'a', x: 300, y: 80 }, { ...note, id: 'b', x: 120, y: 80 }, { ...note, id: 'c', x: 120, y: 260 }];
  for (const { kind, mode } of pasteForms(plan)) {
    const { objects } = placePastedForm(mode, current, '#fff1a5');
    assert.equal(Math.min(...objects.map(({ x }) => x)), 120, kind);
    assert.equal(Math.min(...objects.map(({ y }) => y)), 80, kind);
    assert.equal(objects.map(({ text }) => text).join('\n'), 'Une\nDeux\nTrois', kind);
    assert.ok(objects.every(({ id }) => !current.some(object => object.id === id)), kind);
  }
});

test('the corner button stands outside the selection, then along an edge, then in its corner', () => {
  const size = { width: 36, height: 36 };
  const free = { x: 72, y: 72, width: 1300, height: 760 };
  const outside = (place, selection) => place.x >= selection.x + selection.width || place.y >= selection.y + selection.height;
  const selection = { x: 400, y: 200, width: 300, height: 200 };
  assert.deepEqual(selectionCornerPlace(selection, size, free), { x: 712, y: 412 });

  const low = { ...selection, y: 600, height: 220 };
  const beside = selectionCornerPlace(low, size, free);
  assert.ok(beside.x > low.x + low.width && beside.y + size.height <= free.y + free.height);
  const wide = { x: 100, y: 200, width: 1260, height: 200 };
  const below = selectionCornerPlace(wide, size, free);
  assert.ok(below.y > wide.y + wide.height && below.x + size.width <= free.x + free.width);
  assert.ok(outside(selectionCornerPlace(selection, size, free, { x: 700, y: 400, width: 60, height: 60 }), selection));

  const full = { x: 0, y: 0, width: 4000, height: 4000 };
  assert.deepEqual(selectionCornerPlace(full, size, free), { x: free.x + free.width - 36, y: free.y + free.height - 36 });
  assert.equal(selectionCornerPlace({ ...selection, x: 5000 }, size, free), undefined);
});

test('the remaining redo steps follow the copies of a creation done again', () => {
  const [first, second] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  const other = { undo: [{ kind: 'delete', objectId: 'autre' }], redo: [{ kind: 'create', object: { id: 'autre' } }] };
  const move = { order: 4, undo: [{ kind: 'update', objectId: first, patch: { x: 0 } }], redo: [{ kind: 'update', objectId: first, patch: { x: 96 } }] };
  const link = { undo: [], redo: [{ kind: 'create', object: { id: 'lien', fromId: first, toId: 'autre', tags: [second] } }] };
  const steps = followCopies([other, move, link], new Map([[first, 'copie-1'], [second, 'copie-2']]));
  assert.equal(steps[0], other);
  assert.deepEqual(steps[1], { order: 4, undo: [{ kind: 'update', objectId: 'copie-1', patch: { x: 0 } }],
    redo: [{ kind: 'update', objectId: 'copie-1', patch: { x: 96 } }] });
  assert.deepEqual(steps[2].redo[0].object, { id: 'lien', fromId: 'copie-1', toId: 'autre', tags: ['copie-2'] });
});
