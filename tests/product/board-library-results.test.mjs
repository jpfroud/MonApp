import assert from 'node:assert/strict';
import test from 'node:test';
import { organizeLibraryBoards } from '../../src/board-library-results.ts';

const sample = Object.freeze([
  Object.freeze({ id: 'foreign-10', ownerId: 'other', name: 'Équipe 10', createdAt: '2025-03-01T10:00:00Z' }),
  Object.freeze({ id: 'own-alpha', ownerId: 'me', name: 'Alpha', createdAt: '2025-02-01T10:00:00Z' }),
  Object.freeze({ id: 'own-2', ownerId: 'me', name: 'Équipe 2', createdAt: '2025-04-01T10:00:00Z' }),
  Object.freeze({ id: 'foreign-2', ownerId: 'other', name: 'equipe 2', createdAt: '2025-04-01T12:00:00+02:00' }),
  Object.freeze({ id: 'foreign-unknown', ownerId: 'other', name: 'Zèbre', createdAt: 'indisponible' }),
]);

const ids = boards => boards.map(board => board.id);
const organize = (boards = sample, overrides = {}) =>
  organizeLibraryBoards(boards, { accountId: 'me', ownership: 'all', sort: 'modified', ...overrides });

test('preserves the server order by modification and filters only boards present in the input', () => {
  assert.strictEqual(organize(), sample);
  assert.deepEqual(ids(organize(sample, { ownership: 'owned' })), ['own-alpha', 'own-2']);
  assert.deepEqual(ids(organize(sample, { ownership: 'others' })), ['foreign-10', 'foreign-2', 'foreign-unknown']);
  const alreadyFiltered = [sample[2], sample[0]];
  assert.deepEqual(ids(organize(alreadyFiltered, { ownership: 'owned', sort: 'created' })), ['own-2']);
  assert.deepEqual(ids(organize([], { ownership: 'others', sort: 'name' })), []);
});

test('uses French numeric collation and keeps source order on equivalent titles or dates', () => {
  assert.deepEqual(ids(organize(sample, { sort: 'name' })), ['own-alpha', 'own-2', 'foreign-2', 'foreign-10', 'foreign-unknown']);
  assert.deepEqual(ids(organize(sample, { sort: 'created' })), ['own-2', 'foreign-2', 'foreign-10', 'own-alpha', 'foreign-unknown']);
  assert.deepEqual(ids(sample), ['foreign-10', 'own-alpha', 'own-2', 'foreign-2', 'foreign-unknown']);
});

test('applies ownership using the current account and metadata after a transfer', () => {
  const alternate = { accountId: 'other', ownership: 'owned' };
  const shared = sample[0];
  assert.deepEqual(ids(organize([shared], alternate)), [shared.id]);
  assert.deepEqual(organize([{ ...shared, ownerId: 'me' }], alternate), []);
});
