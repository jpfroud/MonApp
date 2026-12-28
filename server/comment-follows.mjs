import { invalid, RequestError } from './validation.mjs';
import { deletedComment } from './comment-revisions.mjs';

export const commentFollowSchema = `
  CREATE UNIQUE INDEX IF NOT EXISTS comments_by_board_and_id ON comments(board_id, id);
  CREATE TABLE IF NOT EXISTS comment_follows (
    board_id TEXT NOT NULL, root_id TEXT NOT NULL, user_id TEXT NOT NULL,
    PRIMARY KEY (board_id, root_id, user_id),
    FOREIGN KEY (board_id, root_id) REFERENCES comments(board_id, id) ON DELETE CASCADE,
    FOREIGN KEY (board_id, user_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS comment_follows_by_user ON comment_follows(board_id, user_id, root_id);
  CREATE TABLE IF NOT EXISTS comment_follow_all (
    board_id TEXT NOT NULL, user_id TEXT NOT NULL,
    PRIMARY KEY (board_id, user_id),
    FOREIGN KEY (board_id, user_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS comment_follow_mutes (
    board_id TEXT NOT NULL, root_id TEXT NOT NULL, user_id TEXT NOT NULL,
    PRIMARY KEY (board_id, root_id, user_id),
    FOREIGN KEY (board_id, root_id) REFERENCES comments(board_id, id) ON DELETE CASCADE,
    FOREIGN KEY (board_id, user_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS comment_follow_mutes_by_user ON comment_follow_mutes(board_id, user_id, root_id);
`;

const threadFollowerLimit = 500;
const userBoardFollowLimit = 200;
const boardFollowerLimit = 500;
const userBoardMuteLimit = 200;

export function createCommentFollows(db, { requireBoard, transaction }) {
  const statement = Object.fromEntries(Object.entries({
    root: `WITH RECURSIVE lineage(id, parent_id) AS (
      SELECT id, parent_id FROM comments WHERE board_id = ? AND id = ?
      UNION
      SELECT c.id, c.parent_id FROM comments c JOIN lineage child ON c.id = child.parent_id WHERE c.board_id = ?
    ) SELECT l.id, r.deleted_at, EXISTS(
      SELECT 1 FROM comments child WHERE child.board_id = ? AND child.parent_id = l.id
    ) AS has_replies
    FROM lineage l LEFT JOIN comment_revisions r ON r.comment_id = l.id WHERE l.parent_id IS NULL`,
    own: 'SELECT root_id FROM comment_follows WHERE board_id = ? AND user_id = ? ORDER BY root_id',
    exists: 'SELECT 1 FROM comment_follows WHERE board_id = ? AND root_id = ? AND user_id = ?',
    countUser: 'SELECT count(*) AS count FROM comment_follows WHERE board_id = ? AND user_id = ?',
    countThread: 'SELECT count(*) AS count FROM comment_follows WHERE board_id = ? AND root_id = ?',
    insert: 'INSERT INTO comment_follows (board_id, root_id, user_id) VALUES (?, ?, ?)',
    unfollow: 'DELETE FROM comment_follows WHERE board_id = ? AND root_id = ? AND user_id = ?',
    followsAll: 'SELECT 1 FROM comment_follow_all WHERE board_id = ? AND user_id = ?',
    countBoardFollowers: 'SELECT count(*) AS count FROM comment_follow_all WHERE board_id = ?',
    followAll: 'INSERT INTO comment_follow_all (board_id, user_id) VALUES (?, ?)',
    unfollowAll: 'DELETE FROM comment_follow_all WHERE board_id = ? AND user_id = ?',
    boardWatchers: 'SELECT user_id FROM comment_follow_all WHERE board_id = ? AND user_id <> ?',
    ownMutes: 'SELECT root_id FROM comment_follow_mutes WHERE board_id = ? AND user_id = ? ORDER BY root_id',
    muteExists: 'SELECT 1 FROM comment_follow_mutes WHERE board_id = ? AND root_id = ? AND user_id = ?',
    countMutes: 'SELECT count(*) AS count FROM comment_follow_mutes WHERE board_id = ? AND user_id = ?',
    mute: 'INSERT INTO comment_follow_mutes (board_id, root_id, user_id) VALUES (?, ?, ?)',
    unmute: 'DELETE FROM comment_follow_mutes WHERE board_id = ? AND root_id = ? AND user_id = ?',
    replyWatchers: `SELECT follower.user_id FROM (
      SELECT user_id FROM comment_follows WHERE board_id = ? AND root_id = ?
      UNION
      SELECT user_id FROM comment_follow_all WHERE board_id = ?
    ) follower WHERE follower.user_id <> ? AND NOT EXISTS (
      SELECT 1 FROM comment_follow_mutes WHERE board_id = ? AND root_id = ? AND user_id = follower.user_id
    )`,
    rootWatchers: `SELECT user_id FROM comment_follows WHERE board_id = ? AND root_id = ?
      UNION SELECT user_id FROM comment_follow_mutes WHERE board_id = ? AND root_id = ?`,
    discardRoot: 'DELETE FROM comment_follows WHERE board_id = ? AND root_id = ?',
    discardRootMutes: 'DELETE FROM comment_follow_mutes WHERE board_id = ? AND root_id = ?',
    discardBoard: 'DELETE FROM comment_follows WHERE board_id = ?',
    discardBoardMutes: 'DELETE FROM comment_follow_mutes WHERE board_id = ?',
    discardBoardFollowers: 'DELETE FROM comment_follow_all WHERE board_id = ?',
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  const root = (boardId, commentId) => statement.root.get(boardId, commentId, boardId, boardId);
  const followsAll = (boardId, userId) => Boolean(statement.followsAll.get(boardId, userId));
  const mutedCommentIds = (boardId, userId) => statement.ownMutes.all(boardId, userId).map(({ root_id }) => root_id);

  return {
    list(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        return statement.own.all(boardId, userId).map(({ root_id }) => root_id);
      }, 'DEFERRED');
    },
    preferences(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        return { followAll: followsAll(boardId, userId), mutedCommentIds: mutedCommentIds(boardId, userId) };
      }, 'DEFERRED');
    },
    setFollowAll(boardId, userId, followAll, principal) {
      if (typeof followAll !== 'boolean') throw invalid('Préférence de suivi invalide.');
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        const changed = followsAll(boardId, userId) !== followAll;
        if (changed && followAll) {
          if (statement.countBoardFollowers.get(boardId).count >= boardFollowerLimit) {
            throw new RequestError(409, 'comment_follow_all_limit', 'La limite d’abonnés à tous les fils a été atteinte.');
          }
          statement.followAll.run(boardId, userId);
        } else if (changed) {
          statement.unfollowAll.run(boardId, userId);
        }
        return { followAll, mutedCommentIds: mutedCommentIds(boardId, userId), changed };
      });
    },
    set(boardId, userId, commentId, following, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        const thread = root(boardId, commentId);
        if (!thread) throw new RequestError(404, 'comment_not_found', 'Commentaire introuvable.');
        if (thread.deleted_at && !thread.has_replies) {
          if (following) throw deletedComment();
          return { commentId: thread.id, following: false, changed: false };
        }
        const followAll = followsAll(boardId, userId);
        const explicit = Boolean(statement.exists.get(boardId, thread.id, userId));
        const muted = Boolean(statement.muteExists.get(boardId, thread.id, userId));
        const changed = (!muted && (followAll || explicit)) !== following;
        if (!changed) return { commentId: thread.id, following, changed };
        if (following) {
          if (!followAll && !explicit) {
            if (statement.countUser.get(boardId, userId).count >= userBoardFollowLimit
              || statement.countThread.get(boardId, thread.id).count >= threadFollowerLimit) {
              throw new RequestError(409, 'comment_follow_limit', 'La limite d’abonnements a été atteinte.');
            }
            statement.insert.run(boardId, thread.id, userId);
          }
          if (muted) statement.unmute.run(boardId, thread.id, userId);
        } else {
          if (explicit) statement.unfollow.run(boardId, thread.id, userId);
          if (followAll) {
            if (statement.countMutes.get(boardId, userId).count >= userBoardMuteLimit) {
              throw new RequestError(409, 'comment_mute_limit', 'La limite de fils mis en sourdine a été atteinte.');
            }
            statement.mute.run(boardId, thread.id, userId);
          }
        }
        return { commentId: thread.id, following, changed };
      });
    },
    /** L’auteur d’un fil le suit d’office, et peut arrêter. Au-delà des limites, son commentaire part quand même, sans abonnement. */
    followOwn(boardId, rootId, authorId) {
      if (statement.countUser.get(boardId, authorId).count >= userBoardFollowLimit) return false;
      statement.insert.run(boardId, rootId, authorId);
      return true;
    },
    notifyRoot(boardId, authorId, recipients) {
      for (const { user_id: userId } of statement.boardWatchers.all(boardId, authorId)) {
        if (!recipients.has(userId)) recipients.set(userId, 'board-comment');
      }
    },
    notifyReply(boardId, parent, authorId, recipients) {
      const rootId = parent.parent_id ? root(boardId, parent.id)?.id : parent.id;
      if (!rootId) return;
      for (const { user_id: userId } of statement.replyWatchers.all(boardId, rootId, boardId, authorId, boardId, rootId)) {
        if (!recipients.has(userId)) recipients.set(userId, 'thread-reply');
      }
    },
    discardRoot(boardId, commentId) {
      const watchers = statement.rootWatchers.all(boardId, commentId, boardId, commentId).map(({ user_id }) => user_id);
      if (watchers.length) {
        statement.discardRoot.run(boardId, commentId);
        statement.discardRootMutes.run(boardId, commentId);
      }
      return watchers;
    },
    discardBoard(boardId) {
      statement.discardBoard.run(boardId);
      statement.discardBoardMutes.run(boardId);
      statement.discardBoardFollowers.run(boardId);
    },
  };
}
