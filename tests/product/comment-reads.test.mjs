import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isUnread, markedRead, markedUnread, withResolvedReads } from '../../src/board-panels/comment-reads.ts';

const message = (id, userId, createdAt, fields = {}) => ({ id, userId, authorName: userId, text: id, createdAt, ...fields });
const thread = (...messages) => ({ root: messages[0], replies: messages.slice(1) });
const start = { since: '2026-12-23T10:00:00.000Z', read: {}, unread: [] };

test('a thread is unread when someone else wrote after the last reading, never for one’s own words', () => {
  const old = thread(message('ancien', 'jo', '2026-12-23T09:00:00.000Z'));
  const mine = thread(message('mien', 'lou', '2026-12-23T11:00:00.000Z'));
  const answered = thread(mine.root, message('réponse', 'jo', '2026-12-23T12:00:00.000Z'));
  assert.deepEqual([old, mine, answered].map(item => isUnread(item, start, 'lou')), [false, false, true]);
  const read = markedRead(start, answered, 'lou');
  assert.equal(isUnread(answered, read, 'lou'), false);
  assert.equal(markedRead(read, answered, 'lou'), read);
  const later = thread(...[answered.root, ...answered.replies, message('suite', 'jo', '2026-12-23T13:00:00.000Z')]);
  assert.equal(isUnread(later, read, 'lou'), true);
});

test('a thread put back to unread stays so until it is opened, and an answer written after a thread is resolved still shows', () => {
  const old = thread(message('ancien', 'lou', '2026-12-23T09:00:00.000Z'));
  const kept = markedUnread(start, 'ancien');
  assert.equal(isUnread(old, kept, 'lou'), true);
  assert.equal(markedUnread(kept, 'ancien'), kept);
  assert.equal(isUnread(old, markedRead(kept, old, 'lou'), 'lou'), false);
  const resolved = { ...old.root, resolved: true };
  assert.equal(isUnread(thread(resolved), start, 'lou'), false);
  assert.equal(isUnread(thread(resolved, message('après', 'jo', '2026-12-23T12:00:00.000Z')), start, 'lou'), true);
});

test('an answer written just before one’s own, but received after it, is still unread', () => {
  const mine = message('mienne', 'lou', '2026-12-23T12:00:01.000Z');
  const root = message('sujet', 'jo', '2026-12-23T11:00:00.000Z');
  const read = markedRead(start, thread(root, mine), 'lou');
  assert.equal(isUnread(thread(root, message('croisée', 'jo', '2026-12-23T12:00:00.000Z'), mine), read, 'lou'), true);
});

test('a deleted message does not make a thread unread', () => {
  const removed = thread(message('ancien', 'lou', '2026-12-23T09:00:00.000Z'), message('retiré', 'jo', '2026-12-23T12:00:00.000Z', { deletedAt: '2026-12-23T12:01:00.000Z' }));
  assert.equal(isUnread(removed, start, 'lou'), false);
});

test('marks kept by an older page take resolved threads as read once, and nothing else', () => {
  const at = hour => `2026-12-23T${hour}:00:00.000Z`;
  const comments = [message('résolu', 'jo', at(11), { resolved: true }), message('remis', 'jo', at(11), { resolved: true }), message('ouvert', 'jo', at(11), { resolved: false })];
  const reads = withResolvedReads({ ...start, unread: ['remis'] }, comments, 'lou');
  assert.deepEqual(comments.map(root => isUnread(thread(root), reads, 'lou')), [false, true, true]);
  const answer = message('après', 'jo', at(12));
  assert.equal(isUnread(thread(comments[0], answer), reads, 'lou'), true);
  assert.equal(withResolvedReads(reads, [...comments, { ...answer, parentId: 'résolu' }], 'lou'), reads);
});
