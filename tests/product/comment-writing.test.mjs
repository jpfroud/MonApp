import assert from 'node:assert/strict';
import test from 'node:test';
import { createCommentDrafts, refusal } from '../../src/board-panels/comment-drafts.ts';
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

test('leaving warns once while a comment could be lost, and again after a change', () => {
  const drafts = createCommentDrafts();
  const said = [];
  const mayLeave = () => drafts.mayLeave(text => said.push(text));
  drafts.set('new', { text: 'Commencé', mentions: [] });
  assert.deepEqual([drafts.atRisk(), mayLeave(), said], [false, true, []], 'a plain draft holds nobody');
  drafts.depart('new');
  assert.deepEqual([drafts.atRisk(), mayLeave(), mayLeave(), said.length], [true, false, true, 1]);
  drafts.restore('new', { text: 'Commencé', mentions: [], attempt: { id: 'first', text: 'Commencé' } });
  assert.deepEqual([mayLeave(), mayLeave(), said.length], [false, true, 2], 'the text came back: this is new');
  drafts.depart('new');
  drafts.settle('new');
  assert.deepEqual([drafts.atRisk(), mayLeave()], [false, true]);
  drafts.set('edit:one', { text: 'Corrigé', original: '', mentions: [] });
  assert.deepEqual([drafts.atRisk(), mayLeave(), mayLeave()], [true, false, true]);
  drafts.set('edit:one');
  assert.equal(drafts.atRisk(), false);
});

test('only a clear refusal says that nothing was written', () => {
  const answer = (status, message) => Object.assign(new Error(message), { status });
  assert.equal(refusal(answer(409, 'Cet objet a été supprimé.')), 'Cet objet a été supprimé.');
  for (const unknown of [answer(500, 'Erreur'), answer(503, 'Occupé'), new TypeError('Failed to fetch'), undefined]) assert.equal(refusal(unknown), undefined);
});
