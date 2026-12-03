import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { quizRankingFromTotals } from './quiz-ranking.mjs';
import { invalid, RequestError } from './validation.mjs';

const maximumSeats = 2_000;
const maximumRounds = 20;
const pageSize = 25;

export const activityAudienceRankingSchema = `
  CREATE TABLE IF NOT EXISTS board_presentation_quiz_guest_run_uses (
    board_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    PRIMARY KEY (board_id, run_id),
    FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quizzes(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_presentation_quiz_guest_grant_uses (
    grant_id TEXT PRIMARY KEY REFERENCES board_activity_audiences(id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_presentation_quiz_guest_cohorts (
    board_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    grant_id TEXT NOT NULL UNIQUE REFERENCES board_presentation_quiz_guest_grant_uses(grant_id) ON DELETE CASCADE,
    publication_key BLOB CHECK (length(publication_key) = 32),
    PRIMARY KEY (board_id, run_id),
    FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quiz_guest_run_uses(board_id, run_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_presentation_quiz_guest_enrollments (
    board_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    participant_id TEXT NOT NULL REFERENCES board_activity_audience_sessions(participant_id) ON DELETE CASCADE,
    pseudonym TEXT NOT NULL,
    PRIMARY KEY (board_id, run_id, participant_id),
    UNIQUE (board_id, run_id, pseudonym),
    FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quiz_guest_cohorts(board_id, run_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_presentation_quiz_guest_enrollments_session
    ON board_presentation_quiz_guest_enrollments (participant_id);
  CREATE TABLE IF NOT EXISTS board_presentation_quiz_guest_scores (
    board_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    pseudonym TEXT NOT NULL,
    position INTEGER NOT NULL CHECK (position BETWEEN 1 AND ${maximumSeats}),
    rank INTEGER NOT NULL CHECK (rank BETWEEN 1 AND position),
    points INTEGER NOT NULL CHECK (points BETWEEN 0 AND ${maximumRounds * 1000}),
    PRIMARY KEY (board_id, run_id, position),
    UNIQUE (board_id, run_id, pseudonym),
    FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quiz_guest_cohorts(board_id, run_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS board_presentation_quiz_guest_enrollment_deadline
  BEFORE INSERT ON board_presentation_quiz_guest_enrollments
  WHEN EXISTS (
    SELECT 1 FROM board_presentation_quiz_guest_cohorts AS cohort
    JOIN board_activity_audiences AS grant ON grant.id = cohort.grant_id AND grant.board_id = cohort.board_id
    JOIN board_presentation_quiz_rounds AS round ON round.board_id = cohort.board_id
      AND round.run_id = cohort.run_id AND round.activity_id = grant.activity_id
    JOIN board_activities AS question ON question.board_id = round.board_id AND question.id = round.activity_id
    WHERE cohort.board_id = NEW.board_id AND cohort.run_id = NEW.run_id
      AND round.duration_seconds IS NOT NULL AND question.closed_at IS NULL
      AND CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER) >= question.opened_at + round.duration_seconds * 1000
  )
  BEGIN SELECT RAISE(ABORT, 'Presentation quiz deadline reached'); END;
`;

const statusReasons = {
  invitation_unavailable: 'L’invitation au classement a changé ou a expiré.',
  cohort_closed: 'Ce classement ne peut plus être lié à une invitation.',
  round_unavailable: 'L’invitation doit viser une manche ouverte de ce quiz.',
  rounds_open: 'Fermez toutes les manches valides avant de publier le classement invité.',
  fixed_only: 'Le classement invité de ce quiz exige des manches au barème fixe.',
};
const rankingConflict = reason => new RequestError(409, 'activity_audience_ranking_unavailable', statusReasons[reason]);
const guestUnavailable = () => new RequestError(401, 'activity_audience_unavailable', 'Cette participation a expiré ou a été fermée.');
const invalidCursor = () => invalid('Position du classement invité invalide.');

const ranking = quizRankingFromTotals(`
  SELECT en.pseudonym AS participantKey, en.pseudonym,
    SUM(CASE WHEN json_extract(ballot.value, '$') = question.correct_option THEN 1000 ELSE 0 END) AS points
  FROM board_presentation_quiz_rounds AS round
  CROSS JOIN board_activities AS question ON question.board_id = round.board_id AND question.id = round.activity_id
  CROSS JOIN board_activity_guest_responses AS ballot ON ballot.board_id = round.board_id AND ballot.activity_id = round.activity_id
  CROSS JOIN board_presentation_quiz_guest_enrollments AS en ON en.board_id = round.board_id AND en.run_id = round.run_id
    AND en.participant_id = ballot.participant_id
  WHERE round.board_id = ? AND round.run_id = ?
  GROUP BY ballot.participant_id, en.pseudonym
`);

function cursorScope(guest) {
  return Buffer.from(JSON.stringify(['activity-audience-ranking', guest.board_id, guest.id, guest.scope]));
}

function makeCursor(key, guest, position) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(cursorScope(guest));
  const payload = Buffer.alloc(2);
  payload.writeUInt16BE(position);
  return Buffer.concat([iv, cipher.update(payload), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}

function cursorPosition(key, guest, cursor) {
  if (typeof cursor !== 'string' || !/^[A-Za-z0-9_-]{40}$/u.test(cursor)) throw invalidCursor();
  const bytes = Buffer.from(cursor, 'base64url');
  let position;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAAD(cursorScope(guest));
    decipher.setAuthTag(bytes.subarray(14));
    position = Buffer.concat([decipher.update(bytes.subarray(12, 14)), decipher.final()]).readUInt16BE();
  } catch {
    throw invalidCursor();
  }
  if (position < 1 || position >= maximumSeats) throw invalidCursor();
  return position;
}

const projectScore = ({ pseudonym, rank, points }) => ({ pseudonym, rank, points });
const ownerResult = (state, { invitationId, canBind = false, canPublish = false, reason } = {}) => ({
  state, canBind, canPublish, ...(invitationId && { invitationId }), ...(reason && { reason }),
});

// The store calls these methods inside its activity transaction, after checking the live
// owner or pinned guest authorization. Score writes and publication share that transaction.
export function createActivityAudienceRanking(db, { now = Date.now, quizTiming }) {
  const sql = {
    cohort: `SELECT grant_id, publication_key FROM board_presentation_quiz_guest_cohorts WHERE board_id = ? AND run_id = ?`,
    boundActivity: `SELECT 1 FROM board_presentation_quiz_guest_cohorts AS cohort
      JOIN board_presentation_quizzes AS run ON run.board_id = cohort.board_id AND run.id = cohort.run_id
      JOIN board_presentation_quiz_rounds AS round ON round.board_id = cohort.board_id AND round.run_id = cohort.run_id
      WHERE cohort.grant_id = ? AND cohort.board_id = ? AND round.activity_id = ?
        AND (cohort.publication_key IS NOT NULL OR run.status <> 'abandoned')`,
    runUsed: `SELECT 1 FROM board_presentation_quiz_guest_run_uses WHERE board_id = ? AND run_id = ?`,
    grantUsed: `SELECT 1 FROM board_presentation_quiz_guest_grant_uses WHERE grant_id = ?`,
    useRun: `INSERT INTO board_presentation_quiz_guest_run_uses (board_id, run_id) VALUES (?, ?)`,
    useGrant: `INSERT INTO board_presentation_quiz_guest_grant_uses (grant_id) VALUES (?)`,
    bind: `INSERT INTO board_presentation_quiz_guest_cohorts (board_id, run_id, grant_id) VALUES (?, ?, ?)`,
    seal: `UPDATE board_presentation_quiz_guest_cohorts SET publication_key = ?
      WHERE board_id = ? AND run_id = ? AND publication_key IS NULL`,
    freeze: `${ranking}
      INSERT INTO board_presentation_quiz_guest_scores (board_id, run_id, pseudonym, position, rank, points)
      SELECT ?, ?, participantKey, position, rank, points FROM ranked`,
    guest: `SELECT cohort.run_id AS runId, cohort.publication_key AS publicationKey, run.status,
        en.pseudonym, question.closed_at AS closedAt,
        question.opened_at + round.duration_seconds * 1000 AS deadline,
        EXISTS(SELECT 1 FROM board_presentation_quiz_rounds
          WHERE board_id = cohort.board_id AND run_id = cohort.run_id AND speed_bonus = 1) AS hasBonus
      FROM board_presentation_quiz_guest_cohorts AS cohort
      JOIN board_activity_audiences AS grant ON grant.id = cohort.grant_id AND grant.board_id = cohort.board_id
      JOIN board_activity_audience_sessions AS session ON session.audience_id = grant.id
      JOIN board_presentation_quizzes AS run ON run.board_id = cohort.board_id AND run.id = cohort.run_id
      JOIN board_presentation_quiz_rounds AS round ON round.board_id = cohort.board_id
        AND round.run_id = cohort.run_id AND round.activity_id = grant.activity_id
      JOIN board_activities AS question ON question.board_id = round.board_id AND question.id = round.activity_id
        AND question.kind = 'quiz'
      LEFT JOIN board_presentation_quiz_guest_enrollments AS en ON en.board_id = cohort.board_id
        AND en.run_id = cohort.run_id AND en.participant_id = session.participant_id
      WHERE grant.id = ? AND grant.board_id = ? AND grant.activity_id = ?
        AND session.participant_id = ? AND session.scope = ?`,
    priorBallot: `SELECT 1 FROM board_presentation_quiz_rounds AS round
      JOIN board_activity_guest_responses AS ballot ON ballot.board_id = round.board_id AND ballot.activity_id = round.activity_id
      WHERE round.board_id = ? AND round.run_id = ? AND ballot.participant_id = ? LIMIT 1`,
    enroll: `INSERT INTO board_presentation_quiz_guest_enrollments (board_id, run_id, participant_id, pseudonym)
      VALUES (?, ?, ?, ?) ON CONFLICT (board_id, run_id, pseudonym) DO NOTHING`,
    page: `SELECT position, pseudonym, rank, points FROM board_presentation_quiz_guest_scores
      WHERE board_id = ? AND run_id = ? AND position > ? ORDER BY position LIMIT ${pageSize + 1}`,
    mine: `SELECT pseudonym, rank, points FROM board_presentation_quiz_guest_scores
      WHERE board_id = ? AND run_id = ? AND pseudonym = ?`,
  };
  const statements = Object.fromEntries(Object.entries(sql).map(([name, query]) => [name, db.prepare(query)]));

  function grantIsCurrent(grant, boardId, time) {
    return grant?.board_id === boardId && grant.expires_at > time;
  }

  function ownerRead({ boardId, runId, grant, run }) {
    const reason = value => ownerResult('unavailable', { reason: value });
    if (!run || run.id !== runId || run.rounds.length < 2 || run.rounds.length > maximumRounds) {
      return reason('round_unavailable');
    }
    const cohort = statements.cohort.get(boardId, runId);
    if (!grantIsCurrent(grant, boardId, now())) return reason('invitation_unavailable');
    const round = run.rounds.find(row => row.activityId === grant.activity_id && row.kind === 'quiz');
    if (!cohort) {
      if (run.status !== 'draft' || statements.runUsed.get(boardId, runId) || statements.grantUsed.get(grant.id)) {
        return reason('cohort_closed');
      }
      if (!round || round.closedAt !== null) return ownerResult('unbound', { reason: 'round_unavailable' });
      if (run.rounds.some(row => row.speedBonus)) return ownerResult('unbound', { reason: 'fixed_only' });
      return ownerResult('unbound', { invitationId: grant.id, canBind: true });
    }
    if (cohort.grant_id !== grant.id) return reason('cohort_closed');
    const invitationId = grant.id;
    if (cohort.publication_key) return ownerResult('published', { invitationId });
    if (run.status === 'abandoned') return reason('cohort_closed');
    if (!round) return ownerResult('bound', { invitationId, reason: 'round_unavailable' });
    if (run.rounds.some(row => row.speedBonus)) return ownerResult('bound', { invitationId, reason: 'fixed_only' });
    if (run.rounds.some(row => !row.activityId || row.kind !== 'quiz' || row.closedAt == null)) {
      return ownerResult('bound', { invitationId, reason: 'rounds_open' });
    }
    return ownerResult('bound', { invitationId, canPublish: true });
  }

  function bind(request) {
    const state = ownerRead(request);
    if (state.invitationId === request.grant?.id && (state.state === 'bound' || state.state === 'published')) return state;
    if (!state.canBind) throw rankingConflict(state.reason ?? 'round_unavailable');
    const { boardId, runId, grant } = request;
    statements.useRun.run(boardId, runId);
    statements.useGrant.run(grant.id);
    statements.bind.run(boardId, runId, grant.id);
    if (!grantIsCurrent(grant, boardId, now())) throw rankingConflict('invitation_unavailable');
    return ownerResult('bound', { invitationId: grant.id, reason: 'rounds_open' });
  }

  function publish(request) {
    const state = ownerRead(request);
    if (state.state === 'published') return state;
    if (!state.canPublish) throw rankingConflict(state.reason ?? 'rounds_open');
    const { boardId, runId, grant } = request;
    statements.freeze.run(boardId, runId, boardId, runId);
    const key = randomBytes(32);
    if (!grantIsCurrent(grant, boardId, now())) throw rankingConflict('invitation_unavailable');
    if (statements.seal.run(key, boardId, runId).changes !== 1) throw rankingConflict('cohort_closed');
    return ownerResult('published', { invitationId: grant.id });
  }

  function guestState(guest) {
    const time = now();
    if (!guest || !grantIsCurrent(guest, guest.board_id, time)) throw guestUnavailable();
    const expiresInMs = guest.expires_at - time;
    const row = statements.guest.get(guest.id, guest.board_id, guest.activity_id, guest.participant_id, guest.scope);
    if (!row || (!row.publicationKey && (row.status !== 'draft' && row.status !== 'published' || row.hasBonus))) {
      return { snapshot: { state: 'unavailable', expiresInMs } };
    }
    if (row.publicationKey && row.pseudonym) return { snapshot: { state: 'published', expiresInMs }, row };
    if (row.pseudonym) return { snapshot: { state: 'joined', expiresInMs }, row };
    const locked = row.publicationKey || row.closedAt !== null || (row.deadline !== null && time >= row.deadline)
      || statements.priorBallot.get(guest.board_id, row.runId, guest.participant_id);
    return { snapshot: { state: locked ? 'consent-locked' : 'consent-available', expiresInMs }, row };
  }

  function readGuest(guest, cursor = null) {
    const { snapshot, row } = guestState(guest);
    if (snapshot.state !== 'published') {
      if (cursor !== null) throw invalidCursor();
      return snapshot;
    }
    const after = cursor === null ? 0 : cursorPosition(row.publicationKey, guest, cursor);
    const rows = statements.page.all(guest.board_id, row.runId, after);
    const entries = rows.slice(0, pageSize);
    const own = statements.mine.get(guest.board_id, row.runId, row.pseudonym);
    return {
      ...snapshot,
      entries: entries.map(projectScore),
      mine: own ? projectScore(own) : null,
      nextCursor: rows.length > pageSize ? makeCursor(row.publicationKey, guest, entries.at(-1).position) : null,
    };
  }

  function enrollGuest(guest) {
    const { snapshot, row } = guestState(guest);
    if (row?.pseudonym) return readGuest(guest);
    if (snapshot.state !== 'consent-available') {
      throw new RequestError(409, 'activity_audience_ranking_consent_locked', 'Le classement doit être choisi avant votre première réponse et avant la fin de la collecte.');
    }
    quizTiming.requireBeforeDeadline(guest.board_id, guest.activity_id);
    for (let attempt = 0; attempt < 8; attempt++) {
      const pseudonym = `Invité ${randomBytes(8).toString('hex')}`;
      if (!grantIsCurrent(guest, guest.board_id, now())) throw guestUnavailable();
      const result = quizTiming.write(() => statements.enroll.run(guest.board_id, row.runId, guest.participant_id, pseudonym));
      if (result.changes === 1) return readGuest(guest);
    }
    throw new RequestError(503, 'activity_audience_ranking_unavailable', 'L’inscription au classement est momentanément indisponible.');
  }

  return {
    ownerRead, bind, publish, readGuest, enrollGuest,
    enabledFor({ id, board_id, activity_id }) {
      return Boolean(statements.boundActivity.get(id, board_id, activity_id));
    },
  };
}
