import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followingStep, guideSteps, isNewcomer, parseProgress, placeCallout, stepOfCreation, viewMoved } from '../../src/first-steps/first-steps.ts';

const me = 'compte-moi';
const other = 'compte-autre';
const created = '2026-12-22T10:00:00.000Z';
const minutesLater = minutes => new Date(Date.parse(created) + minutes * 60_000).toISOString();
const board = (id, extra = {}) => ({ id, role: 'owner', ownerId: me, createdAt: created, updatedAt: created, ...extra });
const shared = (id, extra = {}) => board(id, { role: 'editor', ownerId: other, ...extra });
const newcomer = (opened, boards, current = boards[0], revisited = false) => isNewcomer({ board: current, userId: me, opened, revisited, boards });

test('the guide names the board only for its owner and skips what a workshop removed', () => {
  assert.deepEqual(guideSteps({ canName: true, canNote: true, canIllustrate: true }), ['name', 'note', 'shape', 'move', 'share']);
  assert.deepEqual(guideSteps({ canName: false, canNote: true, canIllustrate: true }), ['note', 'shape', 'move', 'share']);
  assert.deepEqual(guideSteps({ canName: false, canNote: true, canIllustrate: false }), ['note', 'move', 'share']);
  assert.deepEqual(guideSteps({ canName: false, canNote: false, canIllustrate: false }), ['move', 'share']);
});

test('a step already done by its gesture is not asked again', () => {
  const steps = guideSteps({ canName: true, canNote: true, canIllustrate: true });
  assert.equal(followingStep(steps, 'name', []), 'note');
  assert.equal(followingStep(steps, 'name', ['note', 'shape']), 'move');
  assert.equal(followingStep(steps, 'share', []), 'end');
  assert.equal(followingStep(steps, 'name', ['note', 'shape', 'move', 'share']), 'end');
  assert.equal(followingStep(steps, 'end', []), 'end');
  // Un propriétaire devenu éditeur perd l’étape du nom et reprend à la première qui reste.
  assert.equal(followingStep(guideSteps({ canName: false, canNote: true, canIllustrate: true }), 'name', []), 'note');
});

test('only a person without any trace of work in Canevif is a newcomer', () => {
  assert.equal(newcomer(['un'], [board('un')]), true);
  assert.equal(newcomer([], [board('un', { updatedAt: minutesLater(4) })]), true, 'quelques gestes sur le tableau tout neuf');
  assert.equal(newcomer(['un'], [board('un', { updatedAt: minutesLater(45) })]), false, 'un tableau déjà travaillé, ouvert depuis un autre navigateur');
  assert.equal(newcomer(['un', 'deux'], [board('un')]), false, 'un autre tableau ouvert ici, disparu depuis');
  assert.equal(newcomer(['un'], [board('un'), board('deux')]), false, 'un autre tableau créé');
  assert.equal(newcomer(['un'], [board('un'), shared('deux', { lastEditor: { id: me, name: 'Moi' } })]), false, 'un autre tableau modifié');
  assert.equal(newcomer(['un'], [board('un'), shared('deux', { favorite: true })]), false, 'un favori');
  const known = shared('un', { updatedAt: minutesLater(9000), lastEditor: { id: other, name: 'Autre' } });
  assert.equal(newcomer(['un'], [known], known, true), false, 'le seul tableau partagé, déjà ouvert ici, modifié depuis par un collègue');
});

test('an invited colleague is a newcomer even when the organization already has boards', () => {
  const crowd = [shared('un', { updatedAt: minutesLater(9000), lastEditor: { id: other, name: 'Autre' } }), shared('deux'), shared('trois')];
  assert.equal(newcomer(['un'], crowd), true);
  assert.equal(newcomer(['un'], [shared('un', { lastEditor: { id: me, name: 'Moi' } })]), false);
  assert.equal(newcomer(['un', 'lu'], [board('un'), shared('lu', { role: 'viewer' })]), true, 'lire un tableau n’apprend pas à en remplir un');
  assert.equal(newcomer(['un', 'deux'], [board('un'), shared('deux')]), false);
  // Le tableau reçu à l’ouverture suffit s’il manque à la liste.
  assert.equal(newcomer(['un'], [], board('un')), true);
});

test('notes, shapes, lines and pictures validate their step, nothing else does', () => {
  assert.equal(stepOfCreation(['sticky']), 'note');
  for (const type of ['rect', 'ellipse', 'line', 'arrow', 'connector', 'image']) assert.equal(stepOfCreation([type]), 'shape', type);
  for (const type of ['text', 'frame', 'table', 'pen', 'card']) assert.equal(stepOfCreation([type]), undefined, type);
  assert.equal(stepOfCreation([]), undefined);
});

test('a click that leaves the view in place is not a move', () => {
  const view = { x: 320, y: 220, zoom: 1 };
  assert.equal(viewMoved(view, { ...view }), false);
  assert.equal(viewMoved(view, { ...view, x: 335 }), false);
  assert.equal(viewMoved(view, { ...view, x: 380 }), true);
  assert.equal(viewMoved(view, { ...view, zoom: 1.02 }), false);
  assert.equal(viewMoved(view, { ...view, zoom: 1.2 }), true);
  assert.equal(viewMoved({ ...view, zoom: 0.1 }, { ...view, x: 380, zoom: 0.1 }), false, 'six pixels à l’écran');
});

test('progress is resumed only on its board and only when it is readable', () => {
  const saved = JSON.stringify({ board: 'un', step: 'shape', done: ['name', 'note'] });
  assert.deepEqual(parseProgress(saved, 'un'), { board: 'un', step: 'shape', done: ['name', 'note'] });
  assert.equal(parseProgress(saved, 'deux'), undefined);
  for (const broken of [null, '', '{', '[]', '{"board":"un"}', '{"board":"un","step":"fin","done":[]}', '{"board":"un","step":"note","done":"non"}']) {
    assert.equal(parseProgress(broken, 'un'), undefined, String(broken));
  }
  assert.deepEqual(parseProgress('{"board":"un","step":"note","done":["name","inconnu",3]}', 'un')?.done, ['name']);
});

const overlap = (a, b) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

test('the bubble never covers the button it points to and stays in the window', () => {
  const size = { width: 312, height: 268 };
  for (const width of [320, 360, 390, 600, 839, 840, 1024, 1440, 2560]) for (const height of [360, 480, 640, 768, 900, 1300]) {
    const compact = width < 840;
    const area = { left: compact ? 8 : 68, top: 68, width: width - 8 - (compact ? 8 : 68), height: height - 76 };
    const targets = compact ? [
      [{ left: 54, top: 14, width: 100, height: 34 }, ['below']],
      [{ left: width / 2 - 90, top: height - 50, width: 38, height: 38 }, ['above']],
      [{ left: width - 160, top: height - 114, width: 152, height: 44 }, ['above']],
      [{ left: width - 88, top: 13, width: 38, height: 36 }, ['below']],
    ] : [
      [{ left: 58, top: 19, width: 120, height: 34 }, ['below']],
      ...[0.35, 0.45, 0.9].map(ratio => [{ left: 16, top: 70 + (height - 130) * ratio, width: 40, height: 40 }, ['right']]),
      [{ left: width - 278, top: height - 56, width: 266, height: 44 }, ['above']],
      [{ left: width - 211, top: 18, width: 108, height: 36 }, ['below']],
    ];
    for (const [target, sides] of targets) {
      const place = placeCallout({ target, size, area, sides });
      const box = { left: place.left, top: place.top, width: size.width, height: Math.min(size.height, place.maxHeight) };
      const where = `${width} × ${height} ${JSON.stringify(target)} ${JSON.stringify(place)}`;
      assert.equal(overlap(box, target), false, where);
      assert.ok(box.left >= 0 && box.left + box.width <= width, where);
      assert.ok(box.top >= 0 && box.top + box.height <= height, where);
      assert.ok(place.maxHeight > 120, where);
      const span = place.side === 'right' || place.side === 'left' ? box.height : box.width;
      assert.ok(place.arrow >= 20 && place.arrow <= span - 20, where);
    }
  }
});

test('an open tool panel keeps its place and the bubble stands beside it', () => {
  const panel = { left: 70, top: 207, width: 268, height: 580 };
  const place = placeCallout({ target: { left: 16, top: 325, width: 40, height: 40 }, panel, size: { width: 312, height: 160 },
    area: { left: 68, top: 68, width: 1364, height: 824 }, sides: ['right'] });
  assert.equal(place.side, 'panel');
  assert.equal(place.left >= panel.left + panel.width, true);
  assert.equal(place.top, panel.top);
});
