import { RequestError } from './validation.mjs';

export const quizPublicationBatch = 192;
export const quizScoreLimit = 40_000;

export const quizScoreUnavailable = () => new RequestError(409, 'presentation_quiz_score_unavailable',
  'Le classement ne peut pas être publié. Reprenez la manche avec un nouveau classement si nécessaire.');

const dirtyMember = row => `UPDATE board_presentation_quiz_publications SET inputs_changed = 1
  WHERE board_id = ${row}.board_id AND run_id = ${row}.run_id AND inputs_changed = 0;`;
const dirtyBallot = row => `UPDATE board_presentation_quiz_publications SET inputs_changed = 1
  WHERE board_id = ${row}.board_id AND inputs_changed = 0 AND run_id = (
    SELECT run_id FROM board_presentation_quiz_rounds
      WHERE board_id = ${row}.board_id AND activity_id = ${row}.activity_id
  );`;
const publishingBoard = row => `EXISTS (
    SELECT 1 FROM board_presentation_quiz_publications WHERE board_id = ${row}.board_id AND inputs_changed = 0
  )`;

export const presentationQuizPublicationSchema = `
  CREATE TABLE IF NOT EXISTS board_presentation_quiz_publications (
    board_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    attempt TEXT NOT NULL,
    written INTEGER NOT NULL DEFAULT 0 CHECK (written BETWEEN 0 AND ${quizScoreLimit}),
    inputs_changed INTEGER NOT NULL DEFAULT 0 CHECK (inputs_changed IN (0, 1)),
    PRIMARY KEY (board_id, run_id),
    FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quizzes(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;

  CREATE TRIGGER IF NOT EXISTS quiz_publication_member_insert AFTER INSERT ON board_presentation_quiz_members
    BEGIN ${dirtyMember('NEW')} END;
  CREATE TRIGGER IF NOT EXISTS quiz_publication_member_delete AFTER DELETE ON board_presentation_quiz_members
    BEGIN ${dirtyMember('OLD')} END;
  CREATE TRIGGER IF NOT EXISTS quiz_publication_member_change
    AFTER UPDATE OF pseudonym, board_id, run_id, user_id ON board_presentation_quiz_members
    BEGIN ${dirtyMember('OLD')} ${dirtyMember('NEW')} END;
  CREATE TRIGGER IF NOT EXISTS quiz_publication_ballot_insert AFTER INSERT ON board_activity_responses
    WHEN ${publishingBoard('NEW')}
    BEGIN ${dirtyBallot('NEW')} END;
  CREATE TRIGGER IF NOT EXISTS quiz_publication_ballot_delete AFTER DELETE ON board_activity_responses
    WHEN ${publishingBoard('OLD')}
    BEGIN ${dirtyBallot('OLD')} END;
  CREATE TRIGGER IF NOT EXISTS quiz_publication_ballot_change
    AFTER UPDATE OF board_id, activity_id, user_id, value ON board_activity_responses
    WHEN ${publishingBoard('OLD')} OR ${publishingBoard('NEW')}
    BEGIN ${dirtyBallot('OLD')} ${dirtyBallot('NEW')} END;
`;

// Keep the plan driven by the selected rounds instead of the board's entire activity history.
const selectedBallots = `
  FROM board_presentation_quiz_rounds AS round
  CROSS JOIN board_activities AS question ON question.board_id = round.board_id AND question.id = round.activity_id
  CROSS JOIN board_activity_responses AS ballot ON ballot.board_id = round.board_id AND ballot.activity_id = round.activity_id
  CROSS JOIN board_presentation_quiz_members AS member ON member.board_id = round.board_id AND member.run_id = round.run_id
    AND member.user_id = ballot.user_id
  LEFT JOIN board_presentation_quiz_ballot_speed AS speed ON round.speed_bonus = 1
    AND speed.board_id = round.board_id AND speed.activity_id = round.activity_id AND speed.run_id = round.run_id
    AND speed.user_id = ballot.user_id AND speed.version = ballot.version
  WHERE round.board_id = ? AND round.run_id = ?`;

export const quizMissingSpeedPointsSql = `SELECT 1 ${selectedBallots}
  AND round.speed_bonus = 1 AND speed.speed_points IS NULL LIMIT 1`;

const hasSpeedRound = (board, run) => `EXISTS (SELECT 1 FROM board_presentation_quiz_rounds AS round
  WHERE round.board_id = ${board} AND round.run_id = ${run} AND round.speed_bonus = 1)`;

export const publishQuizScoresSql = `UPDATE board_presentation_quizzes
  SET status = 'published', score_version = ${hasSpeedRound('board_presentation_quizzes.board_id', 'board_presentation_quizzes.id')}
  WHERE board_id = ? AND id = ? AND status = 'draft'`;

export const quizRanking = `WITH totals AS (
  SELECT ballot.user_id AS userId, member.pseudonym,
    SUM(CASE WHEN json_extract(ballot.value, '$') = question.correct_option
      THEN CASE WHEN round.speed_bonus = 1 THEN speed.speed_points ELSE 1000 END ELSE 0 END) AS points
  ${selectedBallots} GROUP BY ballot.user_id, member.pseudonym
), ranked AS (
  SELECT userId, points, RANK() OVER (ORDER BY points DESC) AS rank,
    ROW_NUMBER() OVER (ORDER BY points DESC, pseudonym) AS position FROM totals
)`;

export const quizRankedRowsSql = `${quizRanking}
  SELECT userId, position, rank, points FROM ranked ORDER BY position`;

function validScore(row, position, hasSpeedBonus) {
  return typeof row?.userId === 'string' && row.userId.length > 0 && row.userId.length <= 128
    && row.position === position && Number.isSafeInteger(row.rank) && row.rank > 0 && row.rank <= position
    && Number.isSafeInteger(row.points) && row.points >= 0 && row.points <= 20_000
    && (hasSpeedBonus || row.points % 1000 === 0);
}

// The main connection owns every write. Call these operations inside its activity transaction.
export function prepareQuizPublicationStore(db) {
  const marker = db.prepare(`SELECT work.attempt, work.written, work.inputs_changed AS dirty, run.status,
    ${hasSpeedRound('work.board_id', 'work.run_id')} AS hasSpeedBonus
    FROM board_presentation_quiz_publications work JOIN board_presentation_quizzes run
      ON run.board_id = work.board_id AND run.id = work.run_id
    WHERE work.board_id = ? AND work.run_id = ?`);
  const create = db.prepare(`INSERT INTO board_presentation_quiz_publications (board_id, run_id, attempt)
    SELECT board_id, id, ? FROM board_presentation_quizzes WHERE board_id = ? AND id = ? AND status = 'draft'
    ON CONFLICT (board_id, run_id) DO NOTHING`);
  const ensureCleanup = db.prepare(`INSERT INTO board_presentation_quiz_publications (board_id, run_id, attempt)
    VALUES (?, ?, ?) ON CONFLICT (board_id, run_id) DO NOTHING`);
  const write = db.prepare(`UPDATE board_presentation_quiz_members SET position = ?, rank = ?, points = ?
    WHERE board_id = ? AND run_id = ? AND user_id = ? AND position IS NULL`);
  const written = db.prepare('UPDATE board_presentation_quiz_publications SET written = ? WHERE board_id = ? AND run_id = ? AND attempt = ?');
  const publish = db.prepare(publishQuizScoresSql);
  const scoreExtent = db.prepare(`SELECT count(*) AS total, max(position) AS last FROM board_presentation_quiz_members
    WHERE board_id = ? AND run_id = ? AND position IS NOT NULL`);
  const invalidate = db.prepare('UPDATE board_presentation_quiz_publications SET inputs_changed = 1 WHERE board_id = ? AND run_id = ? AND attempt = ?');
  const remove = db.prepare('DELETE FROM board_presentation_quiz_publications WHERE board_id = ? AND run_id = ? AND attempt = ?');
  const pending = db.prepare(`SELECT board_id AS boardId, run_id AS id, attempt FROM board_presentation_quiz_publications
    ORDER BY board_id, run_id LIMIT 16`);
  const assignedUsers = `SELECT user_id FROM board_presentation_quiz_members
    WHERE board_id = ? AND run_id = ? AND position IS NOT NULL ORDER BY position LIMIT ${quizPublicationBatch}`;
  const reset = db.prepare(`UPDATE board_presentation_quiz_members SET position = NULL, rank = NULL, points = NULL
    WHERE board_id = ? AND run_id = ? AND user_id IN (${assignedUsers})`);
  const purge = condition => db.prepare(`DELETE FROM board_presentation_quiz_members WHERE board_id = ? AND run_id = ? AND user_id IN (
    SELECT user_id FROM board_presentation_quiz_members WHERE board_id = ? AND run_id = ?${condition} LIMIT ${quizPublicationBatch}
  )`);
  const purgePending = purge(' AND position IS NULL');
  const purgeAbandoned = purge('');

  function current({ boardId, id, attempt }) {
    const state = marker.get(boardId, id);
    return state?.attempt === attempt ? state : null;
  }

  return {
    current,
    pending: () => pending.all(),
    pendingFor(boardId, id) {
      const state = marker.get(boardId, id);
      return state ? { boardId, id, attempt: state.attempt } : null;
    },
    begin: ({ boardId, id, attempt }) => create.run(attempt, boardId, id).changes === 1,
    ensureCleanup: ({ boardId, id, attempt }) => ensureCleanup.run(boardId, id, attempt),
    stage(scope, rows) {
      const state = current(scope);
      if (state?.status !== 'draft' || state.dirty || !Array.isArray(rows) || rows.length < 1
        || rows.length > quizPublicationBatch || state.written + rows.length > quizScoreLimit
        || !rows.every((row, index) => validScore(row, state.written + index + 1, state.hasSpeedBonus))) return false;
      const { boardId, id, attempt } = scope;
      for (const { userId, position, rank, points } of rows) {
        if (write.run(position, rank, points, boardId, id, userId).changes !== 1) return false;
      }
      return written.run(state.written + rows.length, boardId, id, attempt).changes === 1;
    },
    publish(scope, count) {
      const state = current(scope);
      if (state?.status !== 'draft' || state.dirty || state.written !== count) return false;
      const { total, last } = scoreExtent.get(scope.boardId, scope.id);
      if (total !== count || (last ?? 0) !== count) return false;
      return publish.run(scope.boardId, scope.id).changes === 1;
    },
    cleanup(scope) {
      const state = current(scope);
      if (!state) return true;
      const { boardId, id, attempt } = scope;
      // Fence any writer before returning a draft's scores to their hidden, unranked state.
      if (state.status === 'draft') invalidate.run(boardId, id, attempt);
      const tidy = state.status === 'draft' ? reset : state.status === 'published' ? purgePending : purgeAbandoned;
      if (tidy.run(boardId, id, boardId, id).changes === quizPublicationBatch) return false;
      remove.run(boardId, id, attempt);
      return true;
    },
  };
}
