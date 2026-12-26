import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardObjectInput, operationInput } from '../../server/validation.mjs';
import { copyObjects, detachExternalLinks, readSelection } from '../../src/clipboard.ts';
import { currentPrototypeInteractions, prototypeFrames, prototypeInteractions, prototypeNavigationTarget } from '../../src/prototype-layout.ts';

const first = { id: 'accueil', type: 'frame', x: 0, y: 0, w: 200, h: 100, text: 'Accueil' };
const nested = { id: 'detail', type: 'frame', x: 30, y: 10, w: 100, h: 50, frameParentId: first.id, text: 'Détail' };
const last = { ...first, id: 'destination', x: 400, text: 'Destination' };
const hotspot = { id: 'action', type: 'rect', x: 40, y: 20, w: 20, h: 10, prototypeTargetId: last.id, text: 'Continuer' };

test('a checkbox marker accepts only a labelled native rectangle without a prototype destination', () => {
  const checkbox = { id: 'checkbox', type: 'rect', x: 40, y: 20, w: 120, h: 30,
    text: 'Activer <les notifications>', prototypeControl: 'checkbox' };
  assert.deepEqual(boardObjectInput(checkbox), checkbox);
  assert.deepEqual(boardObjectInput({ ...checkbox, shape: 'rectangle', prototypeTargetId: null }),
    { ...checkbox, shape: 'rectangle', prototypeTargetId: null });
  assert.equal(boardObjectInput({ ...checkbox, shape: 'rounded-rectangle', text: 'é'.repeat(120) }).prototypeControl, 'checkbox');
  for (const patch of [
    { prototypeControl: 'radio' }, { prototypeControl: null }, { prototypeControl: { kind: 'checkbox' } },
    { type: 'frame' }, { type: 'ellipse' }, { shape: 'diamond' }, { text: '' }, { text: ' \u202e ' },
    { text: 'é'.repeat(121) }, { prototypeTargetId: last.id }, { mindMapParentId: first.id },
  ]) {
    assert.throws(() => boardObjectInput({ ...checkbox, ...patch }), { code: 'invalid_request' });
  }
  assert.throws(() => boardObjectInput({ ...checkbox, checked: true }), { code: 'invalid_request' });
  assert.throws(() => operationInput({ id: 'edit', kind: 'update', objectId: checkbox.id,
    patch: { prototypeControl: 'checkbox' } }), { code: 'invalid_request' });
  assert.deepEqual(boardObjectInput(hotspot), hotspot);
});

test('prototype lists renderable screens in board order, including nested screens', () => {
  const empty = { ...first, id: 'empty', h: 0 };
  const invalid = { ...first, id: 'overflow', x: Number.MAX_VALUE, w: Number.MAX_VALUE };
  assert.deepEqual(prototypeFrames([last, empty, hotspot, nested, invalid, first]).map(frame => frame.id), [last.id, nested.id, first.id]);
  assert.deepEqual(prototypeInteractions([empty, invalid, hotspot], empty.id), []);
});

test('declared frame owns cross-boundary interaction and clips it to screen percentages', () => {
  const clipped = { ...hotspot, x: 20, y: 20, w: 30, h: 60, frameParentId: nested.id };
  const outside = { ...clipped, id: 'outside', x: 135 };
  const tangent = { ...clipped, id: 'tangent', x: 130 };
  const invalidParent = { ...hotspot, id: 'wrong-parent', frameParentId: 'missing' };
  const board = [first, nested, last, clipped, outside, tangent, invalidParent];
  assert.deepEqual(prototypeInteractions(board, first.id), []);
  assert.deepEqual(prototypeInteractions(board, nested.id), [
    { kind: 'link', id: clipped.id, targetId: last.id, label: 'Continuer', left: 0, top: 20, width: 20, height: 80 },
  ]);
});

test('legacy interaction is assigned only to the smallest fully containing screen with stable ties', () => {
  const tied = { ...nested, id: 'autre-detail' };
  const partial = { ...hotspot, id: 'partial', x: 190, frameParentId: null };
  const placed = { ...hotspot, id: 'explicit', frameParentId: first.id };
  const board = [nested, first, last, hotspot, tied, partial, placed];
  assert.deepEqual(prototypeInteractions(board, first.id).map(item => item.id), [placed.id]);
  assert.deepEqual(prototypeInteractions(board, tied.id).map(item => item.id), [hotspot.id]);
  assert.deepEqual(prototypeInteractions(board.slice().reverse(), tied.id).map(item => item.id), [hotspot.id]);
  assert.deepEqual(prototypeInteractions(board, nested.id), []);
});

test('hotspots use bounded literal names and skip unavailable targets or blank footprints', () => {
  const literal = { ...hotspot, id: 'literal', text: '  <b>Suite</b>\u202e\n étape  ', frameParentId: first.id };
  const long = { ...literal, id: 'long-label', text: '😀'.repeat(150) };
  const document = { ...literal, id: 'document', type: 'document', text: 'canevif/document\n{"title":"privé"}' };
  const missing = { ...literal, id: 'unavailable', prototypeTargetId: 'missing-frame' };
  const ordinaryLink = { ...literal, id: 'ordinary-link', prototypeTargetId: null, linkUrl: 'https://example.test/' };
  const zero = { ...literal, id: 'zero', w: 0 };
  const noGeometry = { ...literal, id: 'nan', x: NaN };
  const invisible = { ...literal, id: 'hidden-source', opacity: 0 };
  const emptyText = { ...literal, id: 'empty-text', type: 'text', text: '   ' };
  const pen = { ...literal, id: 'pen', type: 'pen' };
  const labels = prototypeInteractions([first, last, missing, literal, zero, document, noGeometry, pen, invisible, long, emptyText, ordinaryLink], first.id);
  assert.deepEqual(labels.map(({ id, label }) => [id, label]), [
    [literal.id, '<b>Suite</b> étape'], [document.id, 'Ouvrir Destination'], [long.id, '😀'.repeat(120)],
  ]);
});

test('hotspot cap retains the topmost one hundred valid links in canvas order', () => {
  const links = Array.from({ length: 112 }, (_, index) => ({ ...hotspot, id: `link-${index}`, frameParentId: first.id }));
  const top = { ...links[0], layer: 3 };
  const invalid = { ...hotspot, id: 'invalid', prototypeTargetId: 'missing' };
  const actual = prototypeInteractions([first, invalid, last, top, ...links.slice(1)], first.id);
  assert.deepEqual(actual.map(({ id }) => id), [...links.slice(-99).map(({ id }) => id), top.id]);
});

test('overlapping hotspots match the canvas layer order while ties keep board order', () => {
  const top = { ...hotspot, id: 'top', frameParentId: first.id, layer: 5 };
  const low = { ...top, id: 'low', layer: -5 };
  const tied = { ...top, id: 'top-tied' };
  assert.deepEqual(prototypeInteractions([first, top, last, low, tied], first.id).map(({ id }) => id), ['low', 'top', 'top-tied']);
});

test('checkboxes and navigation share screen clipping, visibility, layer order and the cap', () => {
  const check = { id: 'check', type: 'rect', text: 'Confirmer <le choix>', prototypeControl: 'checkbox',
    x: 20, y: 20, w: 30, h: 60, frameParentId: nested.id, layer: 5 };
  const link = { ...hotspot, frameParentId: nested.id };
  const hidden = { ...check, id: 'hidden', opacity: 0 };
  const invalid = { ...check, id: 'invalid', shape: 'diamond', prototypeTargetId: last.id };
  const clipped = [first, nested, last, check, link, hidden, invalid];
  assert.deepEqual(prototypeInteractions(clipped, nested.id), [
    { kind: 'link', id: link.id, targetId: last.id, label: 'Continuer', left: 10, top: 20, width: 20, height: 20 },
    { kind: 'checkbox', id: check.id, label: check.text, left: 0, top: 20, width: 20, height: 80 },
  ]);
  assert.deepEqual(prototypeInteractions(clipped, first.id), []);
  const batch = Array.from({ length: 105 }, (_, index) => ({ ...(index % 2 ? link : check), id: `interaction-${index}`, layer: 0 }));
  assert.deepEqual(prototypeInteractions([first, nested, last, hidden, invalid, ...batch], nested.id)
    .map(({ id }) => id), batch.slice(-100).map(({ id }) => id));
});

test('a pending raster exposes only current matching incarnations and overlap order', () => {
  const lower = { kind: 'checkbox', id: 'lower', label: 'Case', incarnation: 4, left: 0, top: 0, width: 20, height: 20 };
  const upper = { kind: 'link', id: 'upper', label: 'Continuer', targetId: 'target', incarnation: 6, left: 10, top: 10, width: 20, height: 20 };
  const separate = { ...lower, id: 'detached', left: 50, top: 50 };
  const rendered = [lower, upper, separate];
  assert.deepEqual(currentPrototypeInteractions(rendered, [...rendered]), rendered);
  for (const current of [
    [upper, lower, separate],
    [{ ...lower, incarnation: 7 }, upper, separate],
    [lower, { ...upper, incarnation: 7 }, separate],
    [lower, { ...upper, left: 11 }, separate],
    [lower, { ...upper, targetId: 'other' }, separate],
    [lower, separate],
  ]) assert.deepEqual(currentPrototypeInteractions(rendered, current), [separate]);
});

const condition = { id: 'condition', type: 'rect', prototypeControl: 'checkbox', text: 'Ajouter une option',
  x: 420, y: 30, w: 70, h: 26, frameParentId: last.id };
const alternate = { ...last, id: 'autre-destination', x: 700, text: 'Avec option' };
const conditional = { ...hotspot, frameParentId: first.id, prototypeTargetId: null,
  prototypeBranch: { checkboxId: condition.id, checkedTargetId: alternate.id, uncheckedTargetId: last.id } };
const secondCondition = { ...condition, id: 'seconde-condition', x: 720, frameParentId: alternate.id, text: 'Confirmer l’option' };
const compound = { ...conditional, prototypeBranch: { ...conditional.prototypeBranch, andCheckboxId: secondCondition.id } };

test('a conditional hotspot uses a visible checkbox on another screen and keeps either available route', () => {
  const scene = [first, last, alternate, condition, conditional];
  const incarnations = new Map([[conditional.id, 3], [condition.id, 5], [last.id, 7], [alternate.id, 11]]);
  const [action] = prototypeInteractions(scene, first.id, incarnations);
  assert.equal(action.kind, 'branch');
  assert.deepEqual(action.checkbox, { id: condition.id, incarnation: 5 });
  assert.deepEqual(action.checkedTarget, { id: alternate.id, incarnation: 11 });
  assert.deepEqual(action.uncheckedTarget, { id: last.id, incarnation: 7 });
  assert.equal(prototypeInteractions(scene, last.id)[0].kind, 'checkbox');
  assert.equal(prototypeNavigationTarget(action, new Map(), incarnations), last.id);
  assert.equal(prototypeNavigationTarget(action, new Map([[condition.id, 5]]), incarnations), alternate.id);
  assert.equal(prototypeNavigationTarget(action, new Map([[condition.id, 4]]), incarnations), last.id);
  for (const [missing, disabled, retained] of [
    [alternate, 'checkedTarget', 'uncheckedTarget'],
    [last, 'uncheckedTarget', 'checkedTarget'],
  ]) {
    // Keep an eligible screen for the condition itself when the unchecked destination is withdrawn.
    const retainedCase = { ...condition, x: 60, frameParentId: first.id };
    const updated = prototypeInteractions(scene.filter(item => item !== missing && item !== condition).concat(retainedCase), first.id, incarnations);
    const branch = updated.find(item => item.id === conditional.id);
    assert.equal(branch[disabled], null);
    assert.deepEqual(branch[retained], action[retained]);
    const duringDecode = currentPrototypeInteractions([action], [branch]);
    assert.deepEqual(duringDecode[0], branch);
    const inaccessibleChoice = disabled === 'checkedTarget' ? new Map([[condition.id, 5]]) : new Map();
    assert.equal(prototypeNavigationTarget(branch, inaccessibleChoice, incarnations), null);
  }
});

test('conditional projection rejects unavailable controllers and never follows a contradictory direct link', () => {
  const scene = [first, last, alternate];
  for (const checkbox of [
    { ...condition, prototypeControl: undefined }, { ...condition, opacity: 0 },
    { ...condition, prototypeBranch: conditional.prototypeBranch }, { ...condition, x: 900 },
  ]) assert.deepEqual(prototypeInteractions([...scene, conditional, checkbox], first.id), []);
  for (const broken of [
    { ...conditional, prototypeTargetId: last.id },
    { ...conditional, prototypeBranch: { ...conditional.prototypeBranch, checkedTargetId: last.id } },
    { ...conditional, prototypeBranch: { ...conditional.prototypeBranch, extra: true } },
    { ...conditional, prototypeBranch: false, prototypeTargetId: last.id },
  ]) assert.deepEqual(prototypeInteractions([...scene, broken, condition], first.id), []);
});

test('a compound hotspot takes its checked route only with both visible cases checked', () => {
  const scene = [first, last, alternate, condition, compound];
  const incarnations = new Map([[condition.id, 5], [secondCondition.id, 6], [last.id, 7], [alternate.id, 11]]);
  const [action] = prototypeInteractions([...scene, secondCondition], first.id, incarnations);
  assert.equal(action.kind, 'branch');
  assert.deepEqual(action.checkbox, { id: condition.id, incarnation: 5 });
  assert.deepEqual(action.andCheckbox, { id: secondCondition.id, incarnation: 6 });
  for (const [choices, target] of [
    [[], last.id],
    [[[condition.id, 5]], last.id],
    [[[secondCondition.id, 6]], last.id],
    [[[condition.id, 5], [secondCondition.id, 6]], alternate.id],
  ]) assert.equal(prototypeNavigationTarget(action, new Map(choices), incarnations), target);

  assert.deepEqual(prototypeInteractions(scene, first.id, incarnations), []);
  for (const unusable of [
    { ...secondCondition, opacity: 0 },
    { ...secondCondition, x: 1_000 },
    { ...secondCondition, prototypeControl: undefined },
  ]) assert.deepEqual(prototypeInteractions([...scene, unusable], first.id, incarnations), []);
});

test('a retained bitmap cannot use a replaced second case or a changed set of conditions', () => {
  const scene = [first, last, alternate, condition, secondCondition];
  const before = new Map([[condition.id, 5], [secondCondition.id, 6], [last.id, 7], [alternate.id, 11]]);
  const [rendered] = prototypeInteractions([...scene, compound], first.id, before);
  const checked = new Map([[condition.id, 5], [secondCondition.id, 6]]);
  const after = new Map(before).set(secondCondition.id, 20);
  const [recreated] = prototypeInteractions([...scene, compound], first.id, after);
  assert.deepEqual(currentPrototypeInteractions([rendered], [recreated]), []);
  assert.equal(prototypeNavigationTarget(rendered, checked, after), null);
  assert.equal(prototypeNavigationTarget(recreated, checked, after), last.id);
  assert.equal(prototypeNavigationTarget(recreated, new Map(checked).set(secondCondition.id, 20), after), alternate.id);

  const otherCase = { ...secondCondition, id: 'autre-case' };
  const otherRule = { ...compound, prototypeBranch: { ...compound.prototypeBranch, andCheckboxId: otherCase.id } };
  const [different] = prototypeInteractions([...scene, otherCase, otherRule], first.id, new Map(before).set(otherCase.id, 6));
  const [simple] = prototypeInteractions([...scene, conditional], first.id, before);
  for (const current of [different, simple]) assert.deepEqual(currentPrototypeInteractions([rendered], [current]), []);
});

test('a late bitmap never restores a replaced case or a destination with a different incarnation', () => {
  const scene = [first, last, alternate, condition, conditional];
  const before = new Map([[condition.id, 5], [last.id, 7], [alternate.id, 11]]);
  const [rendered] = prototypeInteractions(scene, first.id, before);
  const replacedTarget = new Map(before).set(alternate.id, 16);
  const [liveTarget] = prototypeInteractions(scene, first.id, replacedTarget);
  const [remaining] = currentPrototypeInteractions([rendered], [liveTarget]);
  assert.equal(remaining.checkedTarget, null);
  assert.deepEqual(remaining.uncheckedTarget, rendered.uncheckedTarget);
  assert.equal(prototypeNavigationTarget(rendered, new Map([[condition.id, 5]]), replacedTarget), null);
  const replacedCase = new Map(before).set(condition.id, 20);
  const [liveCase] = prototypeInteractions(scene, first.id, replacedCase);
  assert.deepEqual(currentPrototypeInteractions([rendered], [liveCase]), []);
  assert.equal(prototypeNavigationTarget(rendered, new Map([[condition.id, 5]]), replacedCase), null);
  assert.equal(prototypeNavigationTarget(liveCase, new Map([[condition.id, 5]]), replacedCase), last.id);
});

test('clipboard creates destination before link and remaps independent two-way prototype interactions', () => {
  const forward = { ...hotspot, frameParentId: first.id, linkUrl: 'https://example.test/reference' };
  const backward = { ...hotspot, id: 'return', x: 430, prototypeTargetId: first.id, frameParentId: last.id, text: 'Retour' };
  const copies = copyObjects([forward, backward, last, first]);
  const find = object => copies.find(copy => copy.text === object.text);
  assert.equal(find(forward).prototypeTargetId, find(last).id);
  assert.equal(find(backward).prototypeTargetId, find(first).id);
  assert.equal(find(forward).frameParentId, find(first).id);
  assert.equal(find(backward).frameParentId, find(last).id);
  assert.equal(find(forward).linkUrl, forward.linkUrl);
  assert.ok(copies.indexOf(find(last)) < copies.indexOf(find(forward)));
  assert.ok(copies.indexOf(find(first)) < copies.indexOf(find(backward)));
  assert.ok(copies.indexOf(find(first)) < copies.indexOf(find(forward)));
  assert.ok(copies.indexOf(find(last)) < copies.indexOf(find(backward)));
});

test('clipboard detaches external, missing, or non-frame targets while preserving legacy fields', () => {
  const other = { ...hotspot, id: 'ordinary-shape', prototypeTargetId: undefined };
  delete other.prototypeTargetId;
  const stale = { ...hotspot, id: 'stale', prototypeTargetId: other.id };
  const index = new Map([hotspot, last, other].map(object => [object.id, object]));
  assert.equal(detachExternalLinks([hotspot], id => index.get(id))[0].prototypeTargetId, null);
  const encoded = objects => `Canevif/1\n${JSON.stringify(objects)}`;
  const emptyTransfer = { getData: () => '' };
  const decoded = readSelection(emptyTransfer, encoded([hotspot, stale, other]));
  assert.deepEqual(decoded.map(object => object.prototypeTargetId), [null, null, undefined]);
  assert.equal(copyObjects([hotspot])[0].prototypeTargetId, null);
  assert.ok(!Object.hasOwn(copyObjects([other])[0], 'prototypeTargetId'));
  assert.throws(() => readSelection(emptyTransfer, encoded([{ ...first, prototypeTargetId: last.id }, last])), /prototype invalide/u);
});
