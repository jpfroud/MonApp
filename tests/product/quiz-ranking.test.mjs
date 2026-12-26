import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { quizRankingFromTotals } from '../../server/quiz-ranking.mjs';

test('quiz totals retain zero, share ranks and keep stable pagination positions', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const ranking = quizRankingFromTotals(`
      SELECT column1 AS participantKey, column2 AS pseudonym, column3 AS points
      FROM (VALUES ('other', 'Joueur d', 0), ('tie-z', 'Joueur z', 1000),
        ('first', 'Joueur c', 2000), ('tie-a', 'Joueur a', 1000))
    `);
    const page = db.prepare(`${ranking}
      SELECT participantKey, rank, position, points FROM ranked WHERE position > ? ORDER BY position LIMIT 2`);
    const entries = [...page.all(0), ...page.all(2)].map(({ participantKey, rank, position, points }) =>
      [participantKey, rank, position, points]);
    assert.deepEqual(entries, [
      ['first', 1, 1, 2000], ['tie-a', 2, 2, 1000], ['tie-z', 2, 3, 1000], ['other', 4, 4, 0],
    ]);
    assert.deepEqual(page.all(4), []);
  } finally { db.close(); }
});
