import { randomBytes, randomUUID } from 'node:crypto';
import { activityAction } from './activities.mjs';
import { prepareQuizPublicationStore, presentationQuizPublicationSchema, publishQuizScoresSql, quizMissingSpeedPointsSql,
  quizRanking, quizScoreLimit, quizScoreUnavailable }
  from './presentation-quiz-publication-store.mjs';
import { identifier, invalid, requireRecord, RequestError } from './validation.mjs';

const roundLimit = 20;
const pageSize = 25;
const participantLimit = quizScoreLimit;
const minimumDuration = 15;
const maximumDuration = 120;
const durationColumn = `duration_seconds INTEGER CHECK (duration_seconds BETWEEN ${minimumDuration} AND ${maximumDuration})`;
const canModerate = role => role === 'owner' || role === 'editor';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;

const speedBonusColumn = `speed_bonus INTEGER NOT NULL DEFAULT 0
  CHECK (speed_bonus IN (0, 1) AND (speed_bonus = 0 OR duration_seconds IS NOT NULL))`;
const scoreVersionColumn = `score_version INTEGER NOT NULL DEFAULT 0
  CHECK (score_version IN (0, 1) AND (score_version = 0 OR status = 'published'))`;

const ballotSpeedSchema = `
  CREATE TABLE IF NOT EXISTS board_presentation_quiz_ballot_speed (
    board_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    activity_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    speed_points INTEGER NOT NULL CHECK (speed_points BETWEEN 500 AND 1000),
    PRIMARY KEY (board_id, activity_id, user_id),
    FOREIGN KEY (board_id, activity_id, user_id)
      REFERENCES board_activity_responses(board_id, activity_id, user_id) ON DELETE CASCADE,
    FOREIGN KEY (board_id, run_id, user_id)
      REFERENCES board_presentation_quiz_members(board_id, run_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_presentation_quiz_ballot_speed_run
    ON board_presentation_quiz_ballot_speed (board_id, run_id, user_id);
`;

export const presentationQuizSchema = `
  CREATE TABLE IF NOT EXISTS board_presentation_quizzes (
    ordinal INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    final_frame_id TEXT NOT NULL,
    final_generation INTEGER NOT NULL,
    enrolled INTEGER NOT NULL DEFAULT 0 CHECK (enrolled BETWEEN 0 AND ${participantLimit}),
    status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'abandoned')),
    ${scoreVersionColumn},
    UNIQUE (board_id, id)
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS board_presentation_quizzes_one_draft
    ON board_presentation_quizzes (board_id) WHERE status = 'draft';
  CREATE INDEX IF NOT EXISTS board_presentation_quizzes_latest
    ON board_presentation_quizzes (board_id, ordinal DESC) WHERE status <> 'abandoned';
  CREATE TABLE IF NOT EXISTS board_presentation_quiz_rounds (
    board_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    frame_id TEXT NOT NULL,
    generation INTEGER NOT NULL,
    position INTEGER NOT NULL CHECK (position BETWEEN 1 AND ${roundLimit}),
    activity_id TEXT,
    ${durationColumn},
    ${speedBonusColumn},
    PRIMARY KEY (board_id, run_id, frame_id),
    UNIQUE (board_id, run_id, position),
    FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quizzes(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE UNIQUE INDEX IF NOT EXISTS board_presentation_quiz_rounds_activity
    ON board_presentation_quiz_rounds (board_id, activity_id) WHERE activity_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS board_presentation_quiz_members (
    board_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pseudonym TEXT NOT NULL,
    position INTEGER,
    rank INTEGER,
    points INTEGER,
    PRIMARY KEY (board_id, run_id, user_id),
    UNIQUE (board_id, run_id, pseudonym),
    CHECK ((position IS NULL) = (rank IS NULL) AND (rank IS NULL) = (points IS NULL)),
    FOREIGN KEY (board_id, run_id) REFERENCES board_presentation_quizzes(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE UNIQUE INDEX IF NOT EXISTS board_presentation_quiz_members_score
    ON board_presentation_quiz_members (board_id, run_id, position) WHERE position IS NOT NULL;
` + presentationQuizPublicationSchema + ballotSpeedSchema;

const durationMs = '(round.duration_seconds * 1000)';
const deadlineExpression = `(question.opened_at + ${durationMs})`;
export const quizNativeNowSql = "CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER)";
export const quizSpeedPointsSql = `500 + (500 * max(0, min(${durationMs}, ${deadlineExpression} - ${quizNativeNowSql}))) / ${durationMs}`;
const lateWrite = 'Presentation quiz deadline reached';
const deadlineConflict = () => new RequestError(409, 'activity_deadline_reached', 'Le temps de réponse de cette manche est écoulé.');
const timedRounds = `FROM board_presentation_quiz_rounds AS round
  JOIN board_activities AS question ON question.board_id = round.board_id AND question.id = round.activity_id`;

function ballotDeadlineGuard(table, operation) {
  return `
    CREATE TRIGGER IF NOT EXISTS ${table}_quiz_deadline_${operation.toLowerCase()}
    BEFORE ${operation} ON ${table}
    WHEN EXISTS (
      SELECT 1 ${timedRounds}
      WHERE round.board_id = NEW.board_id AND round.activity_id = NEW.activity_id
        AND round.duration_seconds IS NOT NULL AND ${quizNativeNowSql} >= ${deadlineExpression}
    )
    BEGIN SELECT RAISE(ABORT, '${lateWrite}'); END;
  `;
}

function ballotSpeedTrigger(event) {
  const update = event === 'UPDATE';
  const change = update ? 'UPDATE OF version' : 'INSERT';
  const changedVersion = update ? 'WHEN NEW.version IS NOT OLD.version' : '';
  return `
    CREATE TRIGGER IF NOT EXISTS board_activity_responses_quiz_speed_${event.toLowerCase()}
    AFTER ${change} ON board_activity_responses
    ${changedVersion}
    BEGIN
      INSERT INTO board_presentation_quiz_ballot_speed (board_id, run_id, activity_id, user_id, version, speed_points)
      SELECT NEW.board_id, round.run_id, NEW.activity_id, NEW.user_id, NEW.version, ${quizSpeedPointsSql}
      ${timedRounds}
      JOIN board_presentation_quizzes AS run ON run.board_id = round.board_id AND run.id = round.run_id
      JOIN board_presentation_quiz_members AS member
        ON member.board_id = round.board_id AND member.run_id = round.run_id AND member.user_id = NEW.user_id
      WHERE round.board_id = NEW.board_id AND round.activity_id = NEW.activity_id
        AND round.speed_bonus = 1 AND run.status = 'draft'
      ON CONFLICT (board_id, activity_id, user_id) DO UPDATE SET
        version = excluded.version, speed_points = excluded.speed_points;
    END;
  `;
}

function invalidateSpeedScores(row) {
  return `UPDATE board_presentation_quiz_publications SET inputs_changed = 1
    WHERE board_id = ${row}.board_id AND run_id = ${row}.run_id AND inputs_changed = 0
      AND EXISTS (SELECT 1 FROM board_presentation_quizzes
        WHERE board_id = ${row}.board_id AND id = ${row}.run_id AND status = 'draft');`;
}

function migratePresentationQuizSpeed(db, hasColumn) {
  if (!hasColumn.get('board_presentation_quiz_rounds', 'speed_bonus')) {
    db.exec(`ALTER TABLE board_presentation_quiz_rounds ADD COLUMN ${speedBonusColumn}`);
  }
  if (!hasColumn.get('board_presentation_quizzes', 'score_version')) {
    db.exec(`ALTER TABLE board_presentation_quizzes ADD COLUMN ${scoreVersionColumn}`);
  }
  db.exec(ballotSpeedSchema + ballotSpeedTrigger('INSERT') + ballotSpeedTrigger('UPDATE') + `
    CREATE TRIGGER IF NOT EXISTS presentation_quiz_speed_publication
    BEFORE UPDATE OF status ON board_presentation_quizzes
    WHEN OLD.status = 'draft' AND NEW.status = 'published' AND NEW.score_version IS NOT 1
      AND EXISTS (SELECT 1 FROM board_presentation_quiz_rounds
        WHERE board_id = OLD.board_id AND run_id = OLD.id AND speed_bonus = 1)
    BEGIN SELECT RAISE(ABORT, 'Presentation quiz requires speed scoring'); END;
    CREATE TRIGGER IF NOT EXISTS presentation_quiz_speed_purge
    AFTER UPDATE OF status ON board_presentation_quizzes
    WHEN OLD.status = 'draft' AND NEW.status IN ('published', 'abandoned')
    BEGIN
      DELETE FROM board_presentation_quiz_ballot_speed WHERE board_id = NEW.board_id AND run_id = NEW.id;
    END;
    CREATE TRIGGER IF NOT EXISTS quiz_publication_speed_insert AFTER INSERT ON board_presentation_quiz_ballot_speed
    BEGIN ${invalidateSpeedScores('NEW')} END;
    CREATE TRIGGER IF NOT EXISTS quiz_publication_speed_update AFTER UPDATE ON board_presentation_quiz_ballot_speed
    BEGIN ${invalidateSpeedScores('OLD')} ${invalidateSpeedScores('NEW')} END;
    CREATE TRIGGER IF NOT EXISTS quiz_publication_speed_delete AFTER DELETE ON board_presentation_quiz_ballot_speed
    BEGIN ${invalidateSpeedScores('OLD')} END;
  `);
}

export function migratePresentationQuizTiming(db) {
  const hasColumn = db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?');
  if (!hasColumn.get('board_presentation_quiz_rounds', 'duration_seconds')) {
    db.exec(`ALTER TABLE board_presentation_quiz_rounds ADD COLUMN ${durationColumn}`);
  }

  // These guards keep the cutoff when an older server reopens the same database.
  for (const table of ['board_activity_responses', 'board_activity_guest_responses']) {
    db.exec(ballotDeadlineGuard(table, 'INSERT') + ballotDeadlineGuard(table, 'UPDATE'));
  }
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS board_presentation_quiz_members_deadline
    BEFORE INSERT ON board_presentation_quiz_members
    WHEN EXISTS (
      SELECT 1 ${timedRounds}
      WHERE round.board_id = NEW.board_id AND round.run_id = NEW.run_id
        AND round.duration_seconds IS NOT NULL AND question.closed_at IS NULL
        AND ${quizNativeNowSql} >= ${deadlineExpression}
    )
    BEGIN SELECT RAISE(ABORT, '${lateWrite}'); END;
  `);
  migratePresentationQuizSpeed(db, hasColumn);
}

export function createPresentationQuizTiming(db) {
  const deadline = db.prepare(`SELECT ${deadlineExpression} AS endsAt ${timedRounds}
    WHERE round.board_id = ? AND round.activity_id = ? AND round.duration_seconds IS NOT NULL`);
  const memberRound = db.prepare(`SELECT ${deadlineExpression} AS endsAt,
      CASE WHEN run.status = 'draft' THEN round.speed_bonus END AS speedBonus
      ${timedRounds}
      JOIN board_presentation_quizzes AS run ON run.board_id = round.board_id AND run.id = round.run_id
      WHERE round.board_id = ? AND round.activity_id = ?`);
  return {
    read(boardId, activityId, includeScoring) {
      const round = (includeScoring ? memberRound : deadline).get(boardId, activityId);
      if (!round) return null;
      return {
        ...(round.endsAt !== null && { timing: { endsAt: round.endsAt, serverNow: Date.now() } }),
        ...(round.speedBonus != null && { speedBonus: round.speedBonus === 1 }),
      };
    },
    requireBeforeDeadline(boardId, activityId) {
      const timing = deadline.get(boardId, activityId);
      if (timing && Date.now() >= timing.endsAt) throw deadlineConflict();
    },
    write(operation) {
      try {
        return operation();
      } catch (error) {
        if (error.errcode === 1811 && error.message === lateWrite) throw deadlineConflict();
        throw error;
      }
    },
  };
}

const conflict = (message) => new RequestError(409, 'presentation_quiz_changed', message);
export const presentationQuizUnavailable = () => conflict('Cette zone de présentation n’est plus disponible.');

function runId(value) {
  if (typeof value !== 'string' || !uuid.test(value)) throw invalid('Identifiant de classement invalide.');
  return value.toLowerCase();
}

function exact(input, ...keys) {
  if (Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) {
    throw invalid('Commande de classement invalide.');
  }
}

export function presentationQuizQuery(params, read) {
  const allowed = read ? ['presentation', 'frame', 'step', 'run', 'after'] : ['presentation', 'frame', 'step'];
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1) throw invalid('Vue de classement invalide.');
  }
  const rawStep = params.get('step');
  if (!/^\d{1,16}$/u.test(rawStep ?? '') || !Number.isSafeInteger(Number(rawStep))) {
    throw invalid('Étape de présentation invalide.');
  }
  const run = params.has('run') ? runId(params.get('run')) : null;
  const rawAfter = params.get('after');
  if (rawAfter !== null && (!run || !/^\d{1,5}$/u.test(rawAfter) || Number(rawAfter) > participantLimit)) {
    throw invalid('Position du classement invalide.');
  }
  return { presentation: runId(params.get('presentation')), frame: identifier(params.get('frame')),
    step: Number(rawStep), run, after: Number(rawAfter) };
}

export function presentationQuizAction(value) {
  const input = requireRecord(value);
  const { action } = input;
  const id = runId(input.id);
  if (action === 'create') {
    exact(input, 'action', 'id', 'frames', 'finalFrame');
    if (!Array.isArray(input.frames) || input.frames.length < 2 || input.frames.length > roundLimit) {
      throw invalid('Choisissez entre 2 et 20 zones de quiz.');
    }
    const frames = input.frames.map(frame => identifier(frame));
    const finalFrame = identifier(input.finalFrame);
    if (new Set([...frames, finalFrame]).size !== frames.length + 1) {
      throw invalid('Choisissez des zones distinctes pour les quiz et les résultats.');
    }
    return { action, id, frames, finalFrame };
  }
  if (action === 'open') {
    const timed = Object.hasOwn(input, 'durationSeconds');
    const scoring = Object.hasOwn(input, 'speedBonus');
    const fields = ['action', 'id', 'activity'];
    if (timed) fields.push('durationSeconds');
    if (scoring) fields.push('speedBonus');
    exact(input, ...fields);
    const durationSeconds = timed ? input.durationSeconds : null;
    const speedBonus = scoring ? input.speedBonus : false;
    if (typeof speedBonus !== 'boolean' || (speedBonus && !timed)) {
      throw invalid('Le bonus de vitesse demande une manche chronométrée.');
    }
    if (timed && (!Number.isInteger(durationSeconds) || durationSeconds < minimumDuration || durationSeconds > maximumDuration)) {
      throw invalid('Choisissez une durée entière comprise entre 15 et 120 secondes.');
    }
    const activity = activityAction(input.activity);
    if (activity.action !== 'start' || activity.kind !== 'quiz') throw invalid('Cette manche doit être un quiz.');
    return { action, id, activity, durationSeconds, speedBonus };
  }
  if (action === 'join' || action === 'publish' || action === 'abandon') {
    exact(input, 'action', 'id');
    return { action, id };
  }
  throw invalid('Action de classement inconnue.');
}

export function presentationQuizAudienceAction(value) {
  const input = requireRecord(value);
  const id = runId(input.id);
  if (input.action === 'bind') {
    exact(input, 'action', 'id', 'invitationId');
    return { action: input.action, id, invitationId: runId(input.invitationId) };
  }
  if (input.action === 'publish') {
    exact(input, 'action', 'id');
    return { action: input.action, id };
  }
  throw invalid('Action de classement invité inconnue.');
}

export function createPresentationQuizzes(db, {
  requireBoard, requireCurrentSession, transaction, presentationSequences, activities, deferPublicationCleanup = false,
  quizTiming = createPresentationQuizTiming(db), activityAudience, audienceRanking,
}) {
  const publications = prepareQuizPublicationStore(db);
  const getLatest = db.prepare(`SELECT id, final_frame_id AS finalFrame, final_generation AS finalGeneration, status
    FROM board_presentation_quizzes WHERE board_id = ? AND status <> 'abandoned' ORDER BY ordinal DESC LIMIT 1`);
  const getRun = db.prepare(`SELECT id, final_frame_id AS finalFrame, final_generation AS finalGeneration, status, enrolled
    FROM board_presentation_quizzes WHERE board_id = ? AND id = ?`);
  const getDraft = db.prepare("SELECT id FROM board_presentation_quizzes WHERE board_id = ? AND status = 'draft'");
  const create = db.prepare(`INSERT INTO board_presentation_quizzes (board_id, id, final_frame_id, final_generation, status)
    VALUES (?, ?, ?, ?, 'draft')`);
  const changeStatus = db.prepare('UPDATE board_presentation_quizzes SET status = ? WHERE board_id = ? AND id = ?');
  const addRound = db.prepare(`INSERT INTO board_presentation_quiz_rounds (board_id, run_id, frame_id, generation, position)
    VALUES (?, ?, ?, ?, ?)`);
  const attachActivity = db.prepare(`UPDATE board_presentation_quiz_rounds SET activity_id = ?, duration_seconds = ?, speed_bonus = ?
    WHERE board_id = ? AND run_id = ? AND frame_id = ?`);
  const priorActivityLink = db.prepare('SELECT 1 FROM board_presentation_quiz_rounds WHERE board_id = ? AND activity_id = ?');
  const rounds = db.prepare(`SELECT round.frame_id AS frameId, round.generation, round.activity_id AS activityId,
      round.duration_seconds AS durationSeconds, round.speed_bonus AS speedBonus,
      question.kind AS kind, question.opened_at AS openedAt, question.closed_at AS closedAt, question.correct_option AS correctOption
    FROM board_presentation_quiz_rounds AS round
    LEFT JOIN board_activities AS question ON question.board_id = round.board_id AND question.id = round.activity_id
    WHERE round.board_id = ? AND round.run_id = ? ORDER BY round.position`);
  const participant = db.prepare(`SELECT position, rank, pseudonym, points FROM board_presentation_quiz_members
    WHERE board_id = ? AND run_id = ? AND user_id = ?`);
  const priorAnswer = db.prepare(`SELECT 1 FROM board_presentation_quiz_rounds AS round
    JOIN board_activity_responses AS ballot ON ballot.board_id = round.board_id AND ballot.activity_id = round.activity_id
    WHERE round.board_id = ? AND round.run_id = ? AND ballot.user_id = ? LIMIT 1`);
  const enroll = db.prepare(`INSERT INTO board_presentation_quiz_members (board_id, run_id, user_id, pseudonym)
    VALUES (?, ?, ?, ?) ON CONFLICT (board_id, run_id, pseudonym) DO NOTHING`);
  const recordEnrollment = db.prepare('UPDATE board_presentation_quizzes SET enrolled = enrolled + 1 WHERE board_id = ? AND id = ?');
  const missingSpeed = db.prepare(quizMissingSpeedPointsSql);
  const publish = db.prepare(publishQuizScoresSql);
  const freeze = db.prepare(`${quizRanking} UPDATE board_presentation_quiz_members AS member
    SET position = ranked.position, rank = ranked.rank, points = ranked.points
    FROM ranked WHERE member.board_id = ? AND member.run_id = ? AND member.user_id = ranked.participantKey`);
  const clearPendingParticipants = db.prepare(`DELETE FROM board_presentation_quiz_members
    WHERE board_id = ? AND run_id = ? AND position IS NULL`);
  const page = db.prepare(`SELECT position, rank, pseudonym, points FROM board_presentation_quiz_members
    WHERE board_id = ? AND run_id = ? AND position > ? ORDER BY position LIMIT ${pageSize + 1}`);

  function validFrames(boardId, context, frames) {
    const current = presentationSequences.rankedFrames(boardId, frames);
    if (current.some(frame => !frame || context.deck.get(frame.id)?.generation !== frame.generation)) {
      throw presentationQuizUnavailable();
    }
    return current;
  }

  function validCurrent(boardId, context) {
    const { user, hash } = context.host.session;
    try {
      requireCurrentSession(user.id, hash, Date.now());
      const board = requireBoard(boardId, user.id, canModerate, context.host.ssoPrincipal);
      if (board.draft_scope !== context.scope) throw presentationQuizUnavailable();
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      throw presentationQuizUnavailable();
    }
    if (validFrames(boardId, context, [context.frame.id])[0].generation !== context.frame.generation) {
      throw presentationQuizUnavailable();
    }
  }

  const score = ({ rank, pseudonym, points }) => ({ rank, pseudonym, points });

  function results(boardId, userId, id, after) {
    const rows = page.all(boardId, id, after);
    const entries = rows.slice(0, pageSize);
    const mine = participant.get(boardId, id, userId);
    return { entries: entries.map(score), nextAfter: rows.length > pageSize ? entries.at(-1).position : null,
      mine: mine?.position != null ? score(mine) : null };
  }

  function project(boardId, userId, moderator, context, { run: requested, after }) {
    const run = requested ? getRun.get(boardId, requested) : getLatest.get(boardId);
    const empty = { run: null, frame: null };
    if (!run || run.status === 'abandoned') return empty;
    const atFinal = context.frame.id === run.finalFrame && context.frame.generation === run.finalGeneration;
    const rows = run.status === 'draft' ? rounds.all(boardId, run.id) : [];
    const current = rows.find(row => row.frameId === context.frame.id && row.generation === context.frame.generation);
    if (requested && (!atFinal || run.status !== 'published')) return empty;
    if (!moderator && !atFinal && !current) return empty;
    const summary = { id: run.id, status: run.status,
      ...(moderator && run.status === 'draft' && { total: rows.length, closed: rows.filter(row => row.closedAt != null).length }) };
    if (atFinal) return { run: summary, frame: { kind: 'results', results: run.status === 'published'
      ? results(boardId, userId, run.id, after) : null } };
    if (!current) return { run: summary, frame: null };
    if (!current.activityId) return { run: summary, frame: { kind: 'round', status: 'pending', activity: null } };
    const { activity } = activities.readPresentationRound(boardId, current.activityId, userId);
    if (!activity) return { run: summary, frame: { kind: 'round', status: 'unavailable', activity: null } };
    const expired = activity.timing && activity.timing.serverNow >= activity.timing.endsAt;
    const consent = participant.get(boardId, run.id, userId) ? 'joined'
      : activity.active && !expired && !priorAnswer.get(boardId, run.id, userId) ? 'available' : 'locked';
    return { run: summary, frame: { kind: 'round', status: activity.active ? 'open' : 'closed', activity, consent } };
  }

  function createRun(boardId, context, { id, frames, finalFrame }) {
    const liveFrames = validFrames(boardId, context, [...frames, finalFrame]);
    const final = liveFrames.at(-1);
    const previous = getRun.get(boardId, id);
    if (previous) {
      const previousRounds = rounds.all(boardId, id);
      if (previous.status === 'abandoned' || previous.finalFrame !== final.id || previous.finalGeneration !== final.generation
        || previousRounds.length !== frames.length || previousRounds.some((round, index) =>
          round.frameId !== liveFrames[index].id || round.generation !== liveFrames[index].generation)) {
        throw conflict('Cette tentative de classement correspond à une autre préparation.');
      }
      return;
    }
    if (getDraft.get(boardId)) throw conflict('Terminez ou abandonnez le classement en préparation.');
    create.run(boardId, id, final.id, final.generation);
    for (const [index, frame] of liveFrames.slice(0, -1).entries()) {
      addRound.run(boardId, id, frame.id, frame.generation, index + 1);
    }
  }

  function joinRun(boardId, userId, run, round) {
    if (!round || round.kind !== 'quiz' || round.closedAt !== null) throw conflict('Cette manche ne reçoit plus d’inscriptions.');
    if (participant.get(boardId, run.id, userId)) return;
    quizTiming.requireBeforeDeadline(boardId, round.activityId);
    if (priorAnswer.get(boardId, run.id, userId)) throw conflict('Le classement doit être choisi avant votre première réponse.');
    if (run.enrolled >= participantLimit) throw conflict('La limite de participants au classement est atteinte.');
    for (let attempt = 0; attempt < 4; attempt++) {
      const pseudonym = `Joueur ${randomBytes(8).toString('hex')}`;
      if (quizTiming.write(() => enroll.run(boardId, run.id, userId, pseudonym)).changes) {
        recordEnrollment.run(boardId, run.id);
        return;
      }
    }
    throw conflict('Le pseudonyme n’a pas pu être attribué. Réessayez.');
  }

  function publicationBasis(boardId, context, run, assigned) {
    if (context.frame.id !== run.finalFrame || context.frame.generation !== run.finalGeneration) {
      throw conflict('Ouvrez la zone des résultats pour publier le classement.');
    }
    const liveFrames = validFrames(boardId, context, [...assigned.map(row => row.frameId), run.finalFrame]);
    if (assigned.length < 2 || assigned.length > roundLimit || assigned.some((row, index) =>
      row.generation !== liveFrames[index].generation || row.kind !== 'quiz' || row.closedAt === null)) {
      throw conflict('Fermez toutes les manches valides avant de publier le classement.');
    }
    return JSON.stringify([run.finalFrame, run.finalGeneration, context.host.session.user.id,
      context.host.session.hash, context.scope, assigned]);
  }

  function authorizePublication({ boardId, id, userId, principal, readContext, checkSession }) {
    checkSession();
    const board = requireBoard(boardId, userId, canModerate, principal);
    const context = readContext();
    validCurrent(boardId, context);
    const run = getRun.get(boardId, id);
    if (!run || run.status === 'abandoned') throw conflict('Ce classement a changé.');
    if (context.frame.id !== run.finalFrame || context.frame.generation !== run.finalGeneration) {
      throw conflict('Ouvrez la zone des résultats pour publier le classement.');
    }
    const final = () => project(boardId, userId, canModerate(board.role), context, { run: null, after: 0 });
    if (run.status === 'published') return { done: true, final };
    const anchor = publicationBasis(boardId, context, run, rounds.all(boardId, id));
    return { done: false, anchor, final };
  }

  function anchorMatches(request, expected) {
    const state = authorizePublication(request);
    if (state.done || state.anchor !== expected) throw conflict('Le classement ou la présentation a changé.');
    return state;
  }

  function audienceControl(boardId, userId, principal, readContext, id, command) {
    if (!audienceRanking) throw presentationQuizUnavailable();
    requireBoard(boardId, userId, role => role === 'owner', principal);
    const context = readContext();
    if (context.host.session.user.id !== userId || context.host.session.hash !== principal?.sessionHash) {
      throw new RequestError(403, 'presentation_quiz_audience_host_required', 'Animez cette présentation avec votre session propriétaire.');
    }
    validCurrent(boardId, context);
    const run = getRun.get(boardId, id);
    if (!run) throw presentationQuizUnavailable();
    const assigned = rounds.all(boardId, id);
    const frames = validFrames(boardId, context, [...assigned.map(row => row.frameId), run.finalFrame]);
    if (frames.at(-1).generation !== run.finalGeneration || assigned.some((row, i) => row.generation !== frames[i].generation)) {
      throw presentationQuizUnavailable();
    }
    const currentRound = assigned.find(round => round.frameId === context.frame.id);
    const atFinal = context.frame.id === run.finalFrame;
    if (!currentRound && !atFinal) throw presentationQuizUnavailable();

    const grant = activityAudience.rankingGrant(boardId, userId, principal);
    const scope = { boardId, runId: id, grant, run: { ...run, rounds: assigned } };
    let state = audienceRanking.ownerRead(scope);
    const atInvitationRound = currentRound?.kind === 'quiz' && currentRound.activityId === grant?.activity_id;

    if (command?.action === 'bind') {
      const replay = (state.state === 'bound' || state.state === 'published') && state.invitationId === command.invitationId;
      if (!atInvitationRound || grant.id !== command.invitationId || (!replay && (!state.canBind || currentRound.closedAt !== null))) {
        throw conflict('Ouvrez une manche liée à cette invitation avant de la rattacher.');
      }
      state = audienceRanking.bind(scope);
    } else if (command?.action === 'publish') {
      publicationBasis(boardId, context, run, assigned);
      state = audienceRanking.publish(scope);
      // Check the presenter's proof and the invitation again before committing the now-frozen result.
      validCurrent(boardId, readContext());
      if (activityAudience.rankingGrant(boardId, userId, principal)?.id !== grant?.id) throw presentationQuizUnavailable();
    }

    return { ...state,
      canBind: Boolean(state.canBind && atInvitationRound && currentRound.closedAt === null),
      canPublish: Boolean(state.canPublish && atFinal),
    };
  }

  function changeRun(boardId, userId, context, command) {
    const run = getRun.get(boardId, command.id);
    if (!run) throw conflict('Ce classement a changé.');
    if (command.action === 'abandon' && run.status === 'abandoned') return;
    const atFinal = context.frame.id === run.finalFrame && context.frame.generation === run.finalGeneration;
    if (command.action === 'publish' && run.status === 'published' && atFinal) return;
    if (run.status !== 'draft') throw conflict('Ce classement n’est plus en préparation.');
    if (command.action === 'abandon') {
      if (deferPublicationCleanup) publications.ensureCleanup({ boardId, id: run.id, attempt: randomUUID() });
      else clearPendingParticipants.run(boardId, run.id);
      changeStatus.run('abandoned', boardId, run.id);
      return;
    }
    const assigned = rounds.all(boardId, run.id);
    const round = assigned.find(row => row.frameId === context.frame.id && row.generation === context.frame.generation);
    if (command.action === 'join') return joinRun(boardId, userId, run, round);
    if (command.action === 'open') {
      if (!round || (round.activityId && round.activityId !== command.activity.id)) throw conflict('Cette zone a déjà une manche ou ne fait pas partie du classement.');
      if (!round.activityId && priorActivityLink.get(boardId, command.activity.id)) throw conflict('Ce quiz est déjà associé à une manche.');
      const durationSeconds = command.durationSeconds ?? null;
      const speedBonus = Number(command.speedBonus === true);
      activities.startPresentationQuiz(boardId, userId, command.activity, round.activityId !== null);
      if (!round.activityId) attachActivity.run(command.activity.id, durationSeconds, speedBonus, boardId, run.id, round.frameId);
      else {
        if (round.durationSeconds !== durationSeconds) throw conflict('La durée de cette manche a déjà été enregistrée.');
        if (round.speedBonus !== speedBonus) throw conflict('Le barème de cette manche a déjà été enregistré.');
      }
      return;
    }
    publicationBasis(boardId, context, run, assigned);
    if (missingSpeed.get(boardId, run.id)) throw quizScoreUnavailable();
    freeze.run(boardId, run.id, boardId, run.id);
    clearPendingParticipants.run(boardId, run.id);
    if (publish.run(boardId, run.id).changes !== 1) throw conflict('Le classement a changé.');
  }

  return {
    audience(boardId, userId, principal, readContext, id, command) {
      return transaction(() => audienceControl(boardId, userId, principal, readContext, id, command), command ? undefined : 'DEFERRED');
    },
    publicationPending: publications.pending,
    publicationCleanup(scope) {
      return transaction(() => publications.cleanup(scope));
    },
    publicationValidate(request) {
      return transaction(() => {
        const state = authorizePublication(request);
        const previous = publications.pendingFor(request.boardId, request.id);
        return state.done ? { done: true, result: state.final() } : { done: false, previous };
      });
    },
    publicationBegin(request) {
      return transaction(() => {
        const state = authorizePublication(request);
        if (state.done) return { done: true, result: state.final() };
        const attempt = randomUUID();
        if (!publications.begin({ boardId: request.boardId, id: request.id, attempt })) throw conflict('Le classement a changé.');
        return { done: false, attempt, anchor: state.anchor };
      });
    },
    publicationStage(request, scope, anchor, scores) {
      return transaction(() => {
        anchorMatches(request, anchor);
        if (!publications.stage(scope, scores)) throw conflict('Le classement a changé.');
      });
    },
    publicationCommit(request, scope, anchor, count) {
      return transaction(() => {
        const state = anchorMatches(request, anchor);
        if (!publications.publish(scope, count)) throw conflict('Le classement a changé.');
        return state.final();
      });
    },
    publicationResult(request) {
      return transaction(() => {
        const state = authorizePublication(request);
        if (!state.done) throw conflict('Le classement a changé.');
        return state.final();
      }, 'DEFERRED');
    },
    read(boardId, userId, principal, readContext, query) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, undefined, principal);
        const context = readContext();
        validCurrent(boardId, context);
        return project(boardId, userId, canModerate(board.role), context, query);
      }, 'DEFERRED');
    },
    change(boardId, userId, principal, readContext, command) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, command.action === 'join' ? undefined : canModerate, principal);
        const context = readContext();
        validCurrent(boardId, context);
        if (command.action === 'create') createRun(boardId, context, command);
        else changeRun(boardId, userId, context, command);
        return project(boardId, userId, canModerate(board.role), context, { run: null, after: 0 });
      });
    },
  };
}
