import { randomBytes, randomUUID } from 'node:crypto';
import { activityAction } from './activities.mjs';
import { prepareQuizPublicationStore, presentationQuizPublicationSchema, quizRanking, quizScoreLimit }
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

export const presentationQuizSchema = `
  CREATE TABLE IF NOT EXISTS board_presentation_quizzes (
    ordinal INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    final_frame_id TEXT NOT NULL,
    final_generation INTEGER NOT NULL,
    enrolled INTEGER NOT NULL DEFAULT 0 CHECK (enrolled BETWEEN 0 AND ${participantLimit}),
    status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'abandoned')),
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
` + presentationQuizPublicationSchema;

const deadlineExpression = '(question.opened_at + round.duration_seconds * 1000)';
const nativeNow = "CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER)";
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
        AND round.duration_seconds IS NOT NULL AND ${nativeNow} >= ${deadlineExpression}
    )
    BEGIN SELECT RAISE(ABORT, '${lateWrite}'); END;
  `;
}

export function migratePresentationQuizTiming(db) {
  const durationExists = db.prepare("SELECT 1 FROM pragma_table_info('board_presentation_quiz_rounds') WHERE name = 'duration_seconds'");
  if (!durationExists.get()) db.exec(`ALTER TABLE board_presentation_quiz_rounds ADD COLUMN ${durationColumn}`);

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
        AND ${nativeNow} >= ${deadlineExpression}
    )
    BEGIN SELECT RAISE(ABORT, '${lateWrite}'); END;
  `);
}

export function createPresentationQuizTiming(db) {
  const deadline = db.prepare(`SELECT ${deadlineExpression} AS endsAt ${timedRounds}
    WHERE round.board_id = ? AND round.activity_id = ? AND round.duration_seconds IS NOT NULL`);
  return {
    read(boardId, activityId) {
      const timing = deadline.get(boardId, activityId);
      return timing ? { endsAt: timing.endsAt, serverNow: Date.now() } : null;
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
export const presentationQuizUnavailable = () => conflict('Ce cadre de présentation n’est plus disponible.');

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
      throw invalid('Choisissez entre 2 et 20 cadres de quiz.');
    }
    const frames = input.frames.map(frame => identifier(frame));
    const finalFrame = identifier(input.finalFrame);
    if (new Set([...frames, finalFrame]).size !== frames.length + 1) {
      throw invalid('Choisissez des cadres distincts pour les quiz et les résultats.');
    }
    return { action, id, frames, finalFrame };
  }
  if (action === 'open') {
    const timed = Object.hasOwn(input, 'durationSeconds');
    if (timed) exact(input, 'action', 'id', 'activity', 'durationSeconds');
    else exact(input, 'action', 'id', 'activity');
    const durationSeconds = timed ? input.durationSeconds : null;
    if (timed && (!Number.isInteger(durationSeconds) || durationSeconds < minimumDuration || durationSeconds > maximumDuration)) {
      throw invalid('Choisissez une durée entière comprise entre 15 et 120 secondes.');
    }
    const activity = activityAction(input.activity);
    if (activity.action !== 'start' || activity.kind !== 'quiz') throw invalid('Cette manche doit être un quiz.');
    return { action, id, activity, durationSeconds };
  }
  if (action === 'join' || action === 'publish' || action === 'abandon') {
    exact(input, 'action', 'id');
    return { action, id };
  }
  throw invalid('Action de classement inconnue.');
}

export function createPresentationQuizzes(db, {
  requireBoard, requireCurrentSession, transaction, presentationSequences, activities, deferPublicationCleanup = false,
  quizTiming = createPresentationQuizTiming(db),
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
  const attachActivity = db.prepare(`UPDATE board_presentation_quiz_rounds SET activity_id = ?, duration_seconds = ?
    WHERE board_id = ? AND run_id = ? AND frame_id = ?`);
  const priorActivityLink = db.prepare('SELECT 1 FROM board_presentation_quiz_rounds WHERE board_id = ? AND activity_id = ?');
  const rounds = db.prepare(`SELECT round.frame_id AS frameId, round.generation, round.activity_id AS activityId,
      round.duration_seconds AS durationSeconds,
      question.kind AS kind, question.closed_at AS closedAt, question.correct_option AS correctOption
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
  const freeze = db.prepare(`${quizRanking} UPDATE board_presentation_quiz_members AS member
    SET position = ranked.position, rank = ranked.rank, points = ranked.points
    FROM ranked WHERE member.board_id = ? AND member.run_id = ? AND member.user_id = ranked.userId`);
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
      throw conflict('Ouvrez le cadre des résultats pour publier le classement.');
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
      throw conflict('Ouvrez le cadre des résultats pour publier le classement.');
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
      if (!round || (round.activityId && round.activityId !== command.activity.id)) throw conflict('Ce cadre a déjà une manche ou ne fait pas partie du classement.');
      if (!round.activityId && priorActivityLink.get(boardId, command.activity.id)) throw conflict('Ce quiz est déjà associé à une manche.');
      const durationSeconds = command.durationSeconds ?? null;
      activities.startPresentationQuiz(boardId, userId, command.activity, round.activityId !== null);
      if (round.activityId && round.durationSeconds !== durationSeconds) throw conflict('La durée de cette manche a déjà été enregistrée.');
      if (!round.activityId) attachActivity.run(command.activity.id, durationSeconds, boardId, run.id, round.frameId);
      return;
    }
    publicationBasis(boardId, context, run, assigned);
    freeze.run(boardId, run.id, boardId, run.id);
    clearPendingParticipants.run(boardId, run.id);
    changeStatus.run('published', boardId, run.id);
  }

  return {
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
