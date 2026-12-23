import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmCommentLoss, createCommentDrafts, forgetCommentDrafts, keptCommentDrafts, refusal } from '../../src/board-panels/comment-drafts.ts';
import { layoutCommentPins } from '../../src/board-panels/comment-pin-layout.ts';

test('hundreds of crowded pins keep a bounded search, all shown inside the view', () => {
  const view = { width: 1440, height: 900, size: 36, spacing: 24 };
  const crowds = {
    'one object': index => ({ id: `pin-${index}`, box: { x: 600, y: 300, width: 160, height: 130 } }),
    'one point': index => ({ id: `pin-${index}`, box: { x: 700, y: 400, width: 0, height: 0 } }),
    'a small area': index => ({ id: `pin-${index}`, box: { x: 500 + index * 37 % 200, y: 300 + index * 53 % 200, width: 160, height: 130 } }),
  };
  for (const [name, pinAt] of Object.entries(crowds)) {
    let searches = 0;
    const obstacles = Object.assign([], { find: () => { searches++; } });
    const spots = layoutCommentPins(Array.from({ length: 500 }, (_, index) => pinAt(index)), { ...view, obstacles });
    assert.equal(spots.size, 500, name);
    assert.ok(searches < 5_000, `${name}: ${searches} places searched, 24 for each pin would be 12,000`);
    for (const { x, y } of spots.values()) assert.ok(x >= 8 && y >= 8 && x <= view.width - 44 && y <= view.height - 44, name);
  }
});

test('a failed text comes back to its own field, or waits for the text being written there to leave', () => {
  const drafts = createCommentDrafts();
  let changes = 0;
  const leave = drafts.subscribe(() => { changes++; });
  const failed = (id, text) => ({ text, mentions: [{ userId: 'noa', start: 0, end: 4 }], attempt: { id, text } });
  const [first, second] = [failed('first', '@Noa viens'), failed('second', '@Noa reste')];
  const since = { text: 'Autre chose', mentions: [] };
  const send = draft => { drafts.set('thread', draft); drafts.depart('thread'); };
  send(first);
  assert.equal(drafts.get('thread'), undefined, 'the text leaves its field with the request');
  drafts.restore('thread', first);
  assert.equal(drafts.get('thread'), first, 'an empty field gets the same text, ready to be sent again');

  drafts.depart('thread');
  drafts.set('thread', since);
  drafts.restore('thread', first);
  drafts.resume('thread');
  assert.equal(drafts.get('thread'), since, 'what is being written stays alone');
  drafts.resume('other');
  assert.equal(drafts.get('other'), undefined);
  drafts.depart('thread');
  assert.equal(drafts.get('thread'), undefined, 'the waiting text does not jump in while another leaves');
  drafts.settle('thread');
  assert.equal(drafts.get('thread'), first, 'the field is free: the text is back with its identifier');

  send(second);
  drafts.set('thread', since);
  drafts.restore('thread', second);
  drafts.set('thread', { text: '', mentions: [] });
  assert.equal(drafts.get('thread'), undefined, 'emptying the field brings nothing in');
  send(since);
  drafts.restore('thread', since);
  assert.equal(drafts.get('thread'), since, 'the last text sent comes back to its field, before those that wait');
  const seen = changes;
  leave();
  drafts.set('thread');
  assert.equal(changes, seen);
  drafts.resume('thread');
  assert.equal(drafts.get('thread'), second);
});

test('only an unanswered send or a started revision is at risk', () => {
  const drafts = createCommentDrafts();
  drafts.set('new', { text: 'Commencé', mentions: [] });
  assert.equal(drafts.atRisk(), false, 'a plain draft');
  drafts.depart('new');
  assert.equal(drafts.atRisk(), true, 'a send on its way');
  drafts.restore('new', { text: 'Commencé', mentions: [], attempt: { id: 'first', text: 'Commencé' } });
  assert.equal(drafts.atRisk(), true, 'a send without an answer');
  drafts.depart('new');
  drafts.settle('new');
  assert.equal(drafts.atRisk(), false);
  drafts.set('edit:one', { text: 'Corrigé', original: '', mentions: [] });
  assert.equal(drafts.atRisk(), true, 'a started revision');
  drafts.set('edit:one');
  assert.equal(drafts.atRisk(), false);
});

test('texts stay with their board while the tab lives, for their account only; signing out warns once', () => {
  const guards = new Set();
  globalThis.window = { addEventListener: (_, guard) => guards.add(guard), removeEventListener: (_, guard) => guards.delete(guard) };
  const unloadHeld = () => {
    let held = false;
    for (const guard of guards) guard({ preventDefault: () => { held = true; } });
    return held;
  };
  const warning = /Déconnectez-vous encore une fois pour l’abandonner\./u;
  const first = keptCommentDrafts('camille', 'board-1');
  first.set('new', { text: 'Commencé', mentions: [] });
  assert.equal(keptCommentDrafts('camille', 'board-1'), first, 'coming back to the board gives its texts back');
  assert.equal(keptCommentDrafts('camille', 'board-2').get('new'), undefined);
  assert.equal(unloadHeld(), false);
  confirmCommentLoss();

  first.depart('new');
  assert.equal(unloadHeld(), true, 'whatever board is shown now');
  assert.throws(confirmCommentLoss, warning);
  confirmCommentLoss();
  first.restore('new', { text: 'Commencé', mentions: [], attempt: { id: 'first', text: 'Commencé' } });
  assert.throws(confirmCommentLoss, warning, 'the text came back: this is new');

  const other = keptCommentDrafts('noa', 'board-1');
  assert.deepEqual([other.get('new'), unloadHeld()], [undefined, false], 'the next account finds nothing');
  forgetCommentDrafts('camille');
  assert.equal(keptCommentDrafts('noa', 'board-1'), other, 'a late cleanup only concerns its own account');
  const second = keptCommentDrafts('noa', 'board-2');
  other.set('edit:one', { text: 'Corrigé', original: '', mentions: [] });
  forgetCommentDrafts('noa', 'board-1');
  assert.deepEqual([unloadHeld(), keptCommentDrafts('noa', 'board-2')], [false, second], 'a board left for good only takes its own texts');
  forgetCommentDrafts('noa');
  assert.equal(guards.size, 0);
  assert.notEqual(keptCommentDrafts('noa', 'board-1'), other);
});

test('only a clear refusal carries its reason', () => {
  const answer = (status, message) => Object.assign(new Error(message), { status });
  assert.equal(refusal(answer(409, 'Cet objet a été supprimé.')), 'Cet objet a été supprimé.');
  for (const unknown of [answer(500, 'Erreur'), answer(503, 'Occupé'), new TypeError('Failed to fetch'), undefined]) assert.equal(refusal(unknown), undefined);
});
