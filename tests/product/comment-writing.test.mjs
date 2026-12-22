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

test('a failed text comes back above what was written since, with its mentions in place', () => {
  const drafts = createCommentDrafts();
  let changes = 0;
  const leave = drafts.subscribe(() => { changes++; });
  const lost = { text: '@Noa viens', mentions: [{ userId: 'noa', start: 0, end: 4 }], attempt: { id: 'first', text: '@Noa viens' } };
  drafts.restore('thread', lost);
  assert.equal(drafts.get('thread'), lost, 'an empty field gets the same text, ready to be sent again');
  drafts.set('thread', { text: 'Avec @tableau', mentions: [{ start: 5, end: 13 }] });
  drafts.restore('thread', lost);
  const { text, mentions, attempt } = drafts.get('thread');
  assert.equal(text, '@Noa viens\nAvec @tableau');
  assert.deepEqual(mentions.map(({ start, end }) => text.slice(start, end)), ['@Noa', '@tableau']);
  assert.equal(attempt, undefined, 'a joined text is another text');
  drafts.set('thread', { text: '', mentions: [] });
  assert.equal(drafts.get('thread'), undefined);
  assert.equal(changes, 4);
  leave();
  drafts.set('thread', lost);
  assert.equal(changes, 4);
});

test('only a clear refusal says that nothing was written', () => {
  const answer = (status, message) => Object.assign(new Error(message), { status });
  assert.equal(refusal(answer(409, 'Cet objet a été supprimé.')), 'Cet objet a été supprimé.');
  for (const unknown of [answer(500, 'Erreur'), answer(503, 'Occupé'), new TypeError('Failed to fetch'), undefined]) assert.equal(refusal(unknown), undefined);
});
