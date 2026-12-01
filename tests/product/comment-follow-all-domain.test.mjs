import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { commentFollowSchema, createCommentFollows } from '../../server/comment-follows.mjs';
import { commentRevisionSchema } from '../../server/comment-revisions.mjs';
import { migrateNotificationKinds, notificationSchema } from '../../server/notifications.mjs';
import { RequestError } from '../../server/validation.mjs';

function database(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE board_members (board_id TEXT, user_id TEXT, PRIMARY KEY (board_id, user_id)) STRICT, WITHOUT ROWID;
    CREATE TABLE comments (id TEXT PRIMARY KEY, board_id TEXT NOT NULL, parent_id TEXT) STRICT;
    INSERT INTO board_members VALUES ('board', 'author'), ('board', 'reader'), ('board', 'other');
    INSERT INTO comments VALUES ('root', 'board', NULL), ('reply', 'board', 'root'), ('deleted', 'board', NULL);
    ${commentRevisionSchema}
    ${commentFollowSchema}
    INSERT INTO comment_revisions (comment_id, version, deleted_at) VALUES ('deleted', 1, '2026-01-01');
  `);
  return db;
}

test('follow-all respects private root exceptions, deduplication, caps and membership cleanup', (t) => {
  const db = database(t);
  const membership = db.prepare('SELECT 1 FROM board_members WHERE board_id = ? AND user_id = ?');
  const follows = createCommentFollows(db, {
    requireBoard(boardId, userId) {
      if (!membership.get(boardId, userId)) throw new RequestError(404, 'board_not_found', 'Tableau introuvable.');
    },
    transaction(work, mode = 'IMMEDIATE') {
      db.exec(`BEGIN ${mode}`);
      try {
        const result = work();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  });
  assert.deepEqual(follows.preferences('board', 'reader'), { followAll: false, mutedCommentIds: [] });
  follows.set('board', 'reader', 'root', true);
  assert.equal(follows.setFollowAll('board', 'reader', true).changed, true);
  assert.equal(follows.setFollowAll('board', 'reader', true).changed, false);
  assert.deepEqual(follows.list('board', 'reader'), ['root']);
  follows.setFollowAll('board', 'author', true);
  follows.setFollowAll('board', 'other', true);

  const rootRecipients = new Map([['reader', 'mention']]);
  follows.notifyRoot('board', 'author', rootRecipients);
  assert.deepEqual(Object.fromEntries(rootRecipients), { reader: 'mention', other: 'board-comment' });
  const replies = () => {
    const recipients = new Map([['other', 'board-mention']]);
    follows.notifyReply('board', { id: 'reply', parent_id: 'root' }, 'author', recipients);
    return Object.fromEntries(recipients);
  };
  assert.deepEqual(replies(), { reader: 'thread-reply', other: 'board-mention' });
  assert.deepEqual(follows.set('board', 'reader', 'reply', false), { commentId: 'root', following: false, changed: true });
  assert.deepEqual(follows.list('board', 'reader'), []);
  assert.deepEqual(follows.preferences('board', 'other').mutedCommentIds, []);
  assert.deepEqual(replies(), { other: 'board-mention' });
  assert.deepEqual(follows.setFollowAll('board', 'reader', false).mutedCommentIds, ['root']);
  assert.deepEqual(follows.setFollowAll('board', 'reader', true).mutedCommentIds, ['root']);
  assert.equal(follows.set('board', 'reader', 'root', true).changed, true);
  assert.deepEqual(replies(), { reader: 'thread-reply', other: 'board-mention' });
  assert.equal(follows.set('board', 'reader', 'deleted', false).changed, false);
  assert.throws(() => follows.set('board', 'reader', 'deleted', true), { status: 409, code: 'comment_deleted' });
  assert.deepEqual(follows.preferences('board', 'reader').mutedCommentIds, []);

  db.exec(`
    WITH RECURSIVE generated(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM generated WHERE n < 498)
      INSERT INTO board_members SELECT 'board', 'follower-' || n FROM generated;
    INSERT INTO comment_follow_all SELECT board_id, user_id FROM board_members
      WHERE user_id LIKE 'follower-%' AND user_id <> 'follower-498';
    WITH RECURSIVE generated(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM generated WHERE n < 200)
      INSERT INTO comments SELECT 'mute-' || n, 'board', NULL FROM generated;
    INSERT INTO comment_follow_mutes SELECT 'board', id, 'reader' FROM comments WHERE id LIKE 'mute-%';
    INSERT INTO comment_follows VALUES ('board', 'root', 'reader');
  `);
  assert.throws(() => follows.setFollowAll('board', 'follower-498', true), { status: 409, code: 'comment_follow_all_limit' });
  assert.throws(() => follows.set('board', 'reader', 'root', false), { status: 409, code: 'comment_mute_limit' });
  assert.deepEqual(follows.list('board', 'reader'), ['root']);
  assert.equal(follows.preferences('board', 'reader').mutedCommentIds.length, 200);
  assert.deepEqual(follows.discardRoot('board', 'mute-200'), ['reader']);
  assert.equal(follows.set('board', 'reader', 'root', false).changed, true);

  db.exec("DELETE FROM board_members WHERE board_id = 'board' AND user_id = 'reader'");
  assert.throws(() => follows.preferences('board', 'reader'), { status: 404 });
  db.exec("INSERT INTO board_members VALUES ('board', 'reader')");
  assert.deepEqual(follows.preferences('board', 'reader'), { followAll: false, mutedCommentIds: [] });
  follows.set('board', 'author', 'root', false);
  follows.discardBoard('board');
  assert.deepEqual(follows.preferences('board', 'author'), { followAll: false, mutedCommentIds: [] });
  assert.deepEqual(replies(), { other: 'board-mention' });
});

test('upgrading a thread-reply Inbox preserves read rows and the ordinal high-water mark', (t) => {
  const db = database(t);
  db.exec(notificationSchema.replace(", 'board-comment'", ''));
  db.exec(`
    INSERT INTO notifications (ordinal, id, recipient_id, board_id, comment_id, kind, read)
      VALUES (17, 'previous', 'reader', 'board', 'reply', 'thread-reply', 1);
    UPDATE sqlite_sequence SET seq = 300 WHERE name = 'notifications';
  `);
  migrateNotificationKinds(db);
  migrateNotificationKinds(db);
  db.exec(`INSERT INTO notifications (id, recipient_id, board_id, comment_id, kind)
    VALUES ('new', 'reader', 'board', 'root', 'board-comment');`);
  const rows = db.prepare('SELECT ordinal, id, kind, read FROM notifications ORDER BY ordinal').all();
  assert.deepEqual(rows.map(row => ({ ...row })), [
    { ordinal: 17, id: 'previous', kind: 'thread-reply', read: 1 },
    { ordinal: 301, id: 'new', kind: 'board-comment', read: 0 },
  ]);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
