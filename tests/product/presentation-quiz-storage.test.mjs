import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { activitiesSchema, createActivities, migrateActivities } from '../../server/activities.mjs';
import { createPresentationQuizzes, presentationQuizSchema } from '../../server/presentation-quiz.mjs';

test('ranking pages advance by stable positions while an eligible viewer keeps their score', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys = ON; CREATE TABLE boards (id TEXT PRIMARY KEY); CREATE TABLE users (id TEXT PRIMARY KEY);');
    db.exec(activitiesSchema + presentationQuizSchema);
    migrateActivities(db);
    const board = 'test-board';
    const owner = 'test-owner';
    const scope = 'test-scope';
    const users = db.prepare('INSERT INTO users (id) VALUES (?)');
    db.prepare('INSERT INTO boards (id) VALUES (?)').run(board);
    users.run(owner);
    const members = Array.from({ length: 28 }, (_, index) => {
      const actor = `fixture-reader-${index}`;
      users.run(actor);
      return actor;
    });
    function requireBoard(id, actor, permits = () => true) {
      assert.equal(id, board);
      const role = actor === owner ? 'owner' : 'viewer';
      assert.ok(permits(role));
      return { role, draft_scope: scope };
    }
    function transaction(work) {
      db.exec('BEGIN');
      try { const result = work(); db.exec('COMMIT'); return result; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    }
    const activities = createActivities(db, requireBoard, transaction);
    const sites = ['first', 'second', 'result'].map((id, generation) => ({ id, generation }));
    const deck = new Map(sites.map(item => [item.id, item]));
    const presentationSequences = { rankedFrames: (id, ids) => ids.map(key => deck.get(key)) };
    const tests = createPresentationQuizzes(db, { requireBoard, requireCurrentSession() {}, transaction, presentationSequences, activities });
    let currentFrame = sites[0];
    const context = () => ({ frame: currentFrame, deck, host: { session: { user: { id: owner }, hash: 'fixture' } }, scope });
    const id = randomUUID();
    const change = (user, input) => tests.change(board, user, undefined, context, { id, ...input });
    change(owner, { action: 'create', frames: ['first', 'second'], finalFrame: 'result' });
    for (const [index, frame] of sites.slice(0, 2).entries()) {
      currentFrame = frame;
      const activity = { action: 'start', id: randomUUID(), kind: 'quiz', prompt: 'Question de recette', settings: { options: ['A', 'B'], correctOption: 1 } };
      change(owner, { action: 'open', activity });
      if (index === 0) {
        for (const [position, member] of members.entries()) {
          change(member, { action: 'join' });
          // The last enrollment has no ballot and should be removed at publication.
          if (position === 27) continue;
          activities.change(board, member, { action: 'answer', id: activity.id, value: position === 26 ? 2 : 1, expectedResponseVersion: 0 });
        }
      }
      activities.change(board, owner, { action: 'close', id: activity.id });
    }
    currentFrame = sites[2];
    const first = change(owner, { action: 'publish' }).frame.results;
    assert.equal(first.nextAfter, 25);
    assert.equal(first.entries.length, 25);
    assert.ok(first.entries.every(row => row.points === 1000 && row.rank === 1));
    const read = after => tests.read(board, members[26], undefined, context, { run: id, after }).frame.results;
    const tail = read(first.nextAfter);
    assert.equal(tail.nextAfter, null);
    assert.deepEqual(tail.entries.map(row => [row.rank, row.points]), [[1, 1000], [27, 0]]);
    assert.deepEqual(tail.mine, read(0).mine);
    assert.equal(tail.mine.rank, 27);
    assert.equal(read(0).entries.some(row => row.pseudonym === tail.mine.pseudonym), false);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_members').get().total, 27);
    assert.equal(db.prepare('EXPLAIN QUERY PLAN SELECT position FROM board_presentation_quiz_members WHERE board_id = ? AND run_id = ? AND position > ? ORDER BY position').all(board, id, 25)
      .some(row => /board_presentation_quiz_members_score/u.test(row.detail)), true);
    db.prepare('DELETE FROM users WHERE id = ?').run(members[26]);
    assert.equal(read(0).mine, null);
    db.prepare('DELETE FROM boards WHERE id = ?').run(board);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_presentation_quizzes').get().total, 0);
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_presentation_quiz_members').get().total, 0);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); }
});
