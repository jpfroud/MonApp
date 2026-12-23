import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isUnread, markedRead, markedUnread } from '../../src/board-panels/comment-reads.ts';

const message = (id, userId, createdAt, fields = {}) => ({ id, userId, authorName: userId, text: id, createdAt, ...fields });
const thread = (...messages) => ({ root: messages[0], replies: messages.slice(1) });
const start = { since: '2026-12-23T10:00:00.000Z', read: {}, unread: [] };

test('a thread is unread when someone else wrote after the last reading, never for one’s own words', () => {
  const old = thread(message('ancien', 'jo', '2026-12-23T09:00:00.000Z'));
  const mine = thread(message('mien', 'lou', '2026-12-23T11:00:00.000Z'));
  const answered = thread(mine.root, message('réponse', 'jo', '2026-12-23T12:00:00.000Z'));
  assert.deepEqual([old, mine, answered].map(item => isUnread(item, start, 'lou')), [false, false, true]);
  const read = markedRead(start, answered);
  assert.equal(isUnread(answered, read, 'lou'), false);
  assert.equal(markedRead(read, answered), read);
  const later = thread(...[answered.root, ...answered.replies, message('suite', 'jo', '2026-12-23T13:00:00.000Z')]);
  assert.equal(isUnread(later, read, 'lou'), true);
});

test('a thread put back to unread stays so until it is opened, and a resolved one asks for nothing', () => {
  const old = thread(message('ancien', 'lou', '2026-12-23T09:00:00.000Z'));
  const kept = markedUnread(start, 'ancien');
  assert.equal(isUnread(old, kept, 'lou'), true);
  assert.equal(markedUnread(kept, 'ancien'), kept);
  assert.equal(isUnread(old, markedRead(kept, old), 'lou'), false);
  assert.equal(isUnread(thread({ ...old.root, resolved: true }), kept, 'lou'), false);
});

test('a deleted message does not make a thread unread', () => {
  const removed = thread(message('ancien', 'lou', '2026-12-23T09:00:00.000Z'), message('retiré', 'jo', '2026-12-23T12:00:00.000Z', { deletedAt: '2026-12-23T12:01:00.000Z' }));
  assert.equal(isUnread(removed, start, 'lou'), false);
});
