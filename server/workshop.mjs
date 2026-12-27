import { randomUUID } from 'node:crypto';
import { timerSoundInput } from './facilitation.mjs';
import { createMutationRate } from './mutation-rate.mjs';
import { identifier, invalid, RequestError, requiredText } from './validation.mjs';

export const workshopSchema = `
  CREATE TABLE IF NOT EXISTS workshop_timers (
    board_id TEXT PRIMARY KEY REFERENCES boards(id), ends_at INTEGER,
    duration_seconds INTEGER NOT NULL CHECK(duration_seconds BETWEEN 1 AND 7200)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS workshop_timer_phases (
    board_id TEXT PRIMARY KEY REFERENCES workshop_timers(board_id) ON DELETE CASCADE,
    token TEXT NOT NULL, remaining_ms INTEGER CHECK(remaining_ms BETWEEN 1 AND 7200000)
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS workshop_timer_insert_phase AFTER INSERT ON workshop_timers
  WHEN NEW.ends_at IS NOT NULL
  BEGIN
    INSERT INTO workshop_timer_phases (board_id, token) VALUES (NEW.board_id, lower(hex(randomblob(16))));
  END;
  CREATE TRIGGER IF NOT EXISTS workshop_timer_replace_phase AFTER UPDATE OF ends_at ON workshop_timers
  BEGIN
    DELETE FROM workshop_timer_phases WHERE board_id = NEW.board_id;
    INSERT INTO workshop_timer_phases (board_id, token)
      SELECT NEW.board_id, lower(hex(randomblob(16))) WHERE NEW.ends_at IS NOT NULL;
  END;
  INSERT INTO workshop_timer_phases (board_id, token)
    SELECT board_id, lower(hex(randomblob(16))) FROM workshop_timers WHERE ends_at IS NOT NULL
    ON CONFLICT(board_id) DO NOTHING;
  CREATE TABLE IF NOT EXISTS workshop_polls (
    ordinal INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, board_id TEXT NOT NULL REFERENCES boards(id),
    title TEXT NOT NULL, opened_at INTEGER NOT NULL, closed_at INTEGER
  ) STRICT;
  CREATE INDEX IF NOT EXISTS workshop_polls_by_board ON workshop_polls(board_id, ordinal DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS workshop_active_poll ON workshop_polls(board_id) WHERE closed_at IS NULL;
  CREATE TABLE IF NOT EXISTS workshop_options (
    poll_id TEXT NOT NULL REFERENCES workshop_polls(id), id TEXT NOT NULL,
    position INTEGER NOT NULL, label TEXT NOT NULL,
    PRIMARY KEY (poll_id, id), UNIQUE (poll_id, position)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS workshop_ballots (
    poll_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id), option_id TEXT NOT NULL,
    PRIMARY KEY (poll_id, user_id),
    FOREIGN KEY (poll_id, option_id) REFERENCES workshop_options(poll_id, id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS workshop_ballots_by_option ON workshop_ballots(poll_id, option_id);
`;

const timerExtensionSeconds = 60;
const timerMaximumSeconds = 7200;

/** Phase du minuteur vue par la page, `null` si aucune ne courait. Une page ancienne ne la donne pas. */
function expectedPhase({ expectedPhaseToken }) {
  if (expectedPhaseToken === undefined) return {};
  return { expectedPhaseToken: expectedPhaseToken === null ? null : identifier(expectedPhaseToken) };
}

/** Minuteur en marche que la page voit, désigné par son échéance. */
function timerPhase(input) {
  const { action, expectedEndsAt, expectedTimerToken } = input;
  if (!Number.isSafeInteger(expectedEndsAt) || expectedEndsAt < 1) {
    throw invalid('Indiquez l’échéance actuelle du minuteur.');
  }
  return { action, expectedEndsAt,
    ...((action === 'timer-pause' || expectedTimerToken !== undefined) && { expectedTimerToken: identifier(expectedTimerToken) }) };
}

export function workshopAction(input) {
  switch (input.action) {
    case 'timer-start': {
      const { durationSeconds } = input;
      if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > timerMaximumSeconds) {
        throw invalid('Le minuteur doit durer entre 1 et 7 200 secondes.');
      }
      return { action: input.action, durationSeconds, ...expectedPhase(input) };
    }
    case 'timer-extend': {
      const { seconds = timerExtensionSeconds, expectedPauseToken } = input;
      if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds >= timerMaximumSeconds) throw invalid('Ajoutez de 1 seconde à moins de deux heures.');
      if (expectedPauseToken === undefined) return { ...timerPhase(input), seconds };
      return { action: input.action, seconds, expectedPauseToken: identifier(expectedPauseToken) };
    }
    case 'timer-pause':
      return timerPhase(input);
    case 'timer-resume':
      return { action: input.action, expectedPauseToken: identifier(input.expectedPauseToken) };
    case 'vote-start': {
      const title = requiredText(input.title, 'La question', 140);
      if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 10) {
        throw invalid('Le vote doit proposer entre 2 et 10 choix.');
      }
      const options = input.options.map((option) => requiredText(option, 'Le choix', 100));
      const distinct = new Set(options.map((option) => option.normalize('NFKC').toLowerCase()));
      if (distinct.size !== options.length) throw invalid('Les choix doivent être différents.');
      return { action: input.action, title, options };
    }
    case 'vote-cast':
      return { action: input.action, optionId: identifier(input.optionId) };
    case 'timer-sound':
      return { action: input.action, sound: timerSoundInput(input.sound) };
    case 'timer-stop':
      return { action: input.action, ...expectedPhase(input) };
    case 'vote-close':
      return { action: input.action, ...(input.expectedVoteId !== undefined && { expectedVoteId: identifier(input.expectedVoteId) }) };
    default:
      throw invalid('Action d’atelier inconnue.');
  }
}

const timerChanged = () => new RequestError(409, 'workshop_timer_changed', 'Le minuteur a changé. Vérifiez son état avant de réessayer.');

export function liveWorkshopTimer({ endsAt, durationSeconds, pausedRemainingMs, sound }, serverNow = Date.now()) {
  return { endsAt: endsAt > serverNow ? endsAt : null, durationSeconds, serverNow,
    ...(endsAt === null && pausedRemainingMs && { pausedRemainingMs }), ...(sound && { sound }) };
}

const ownerOnly = { canFacilitate: board => board.role === 'owner', timerSound: () => undefined };

export function createWorkshop(db, requireBoard, transaction, facilitation = ownerOnly) {
  const statement = Object.fromEntries(Object.entries({
    timer: `SELECT t.ends_at, t.duration_seconds, p.token, p.remaining_ms
      FROM workshop_timers t LEFT JOIN workshop_timer_phases p ON t.board_id = p.board_id
      WHERE t.board_id = ?`,
    pauseTimer: 'INSERT INTO workshop_timer_phases (board_id, token, remaining_ms) VALUES (?, ?, ?)',
    startTimer: `INSERT INTO workshop_timers (board_id, ends_at, duration_seconds) VALUES (?, ?, ?)
      ON CONFLICT(board_id) DO UPDATE SET ends_at = excluded.ends_at, duration_seconds = excluded.duration_seconds`,
    stopTimer: 'UPDATE workshop_timers SET ends_at = NULL WHERE board_id = ?',
    latestPoll: 'SELECT id, title, closed_at FROM workshop_polls WHERE board_id = ? ORDER BY ordinal DESC LIMIT 1',
    startPoll: 'INSERT INTO workshop_polls (id, board_id, title, opened_at) VALUES (?, ?, ?, ?)',
    closePoll: 'UPDATE workshop_polls SET closed_at = ? WHERE id = ? AND closed_at IS NULL',
    options: 'SELECT id, label FROM workshop_options WHERE poll_id = ? ORDER BY position',
    insertOption: 'INSERT INTO workshop_options (poll_id, id, position, label) VALUES (?, ?, ?, ?)',
    selectedOption: 'SELECT id FROM workshop_options WHERE poll_id = ? AND id = ?',
    myBallot: 'SELECT option_id FROM workshop_ballots WHERE poll_id = ? AND user_id = ?',
    countBallots: 'SELECT option_id, count(*) AS votes FROM workshop_ballots WHERE poll_id = ? GROUP BY option_id',
    upsertBallot: `INSERT INTO workshop_ballots (poll_id, user_id, option_id) VALUES (?, ?, ?)
      ON CONFLICT(poll_id, user_id) DO UPDATE SET option_id = excluded.option_id`,
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  // Chaque commande du minuteur part à toutes les pages ouvertes.
  const rateLimit = createMutationRate({ db, limit: 60, window: 10_000, maxUsers: 10_000,
    message: 'Trop de commandes d’atelier à la suite. Réessayez dans un instant.' });

  function readTimer(boardId) {
    const row = statement.timer.get(boardId);
    return { endsAt: row?.ends_at ?? null, durationSeconds: row?.duration_seconds ?? 0, sound: facilitation.timerSound(boardId),
      ...(row?.token && (row.ends_at === null
        ? { pauseToken: row.token, pausedRemainingMs: row.remaining_ms }
        : { timerToken: row.token })) };
  }

  function state(boardId, userId, pauseSupported, facilitates) {
    const stored = readTimer(boardId);
    const { endsAt, durationSeconds, serverNow, pausedRemainingMs, sound } = liveWorkshopTimer(stored);
    const timer = { endsAt, durationSeconds, ...(pauseSupported && sound && { sound }),
      ...(pausedRemainingMs && { pausedRemainingMs }),
      ...(pauseSupported && { serverNow }),
      ...(pauseSupported && facilitates && stored.pauseToken && { pauseToken: stored.pauseToken }),
      ...(pauseSupported && facilitates && endsAt !== null && stored.timerToken && { timerToken: stored.timerToken }) };
    const poll = statement.latestPoll.get(boardId);
    const workshop = { timer, ...(pauseSupported && { timerPauseSupported: true, timerExtensionSupported: true }) };
    if (!poll) return { ...workshop, vote: null };

    const active = poll.closed_at === null;
    const totals = new Map(active ? [] : statement.countBallots.all(poll.id).map(({ option_id, votes }) => [option_id, votes]));
    const options = statement.options.all(poll.id).map(({ id, label }) => ({ id, label, count: totals.get(id) ?? 0 }));
    return {
      ...workshop,
      vote: { id: poll.id, title: poll.title, options, active, myOptionId: statement.myBallot.get(poll.id, userId)?.option_id ?? null },
    };
  }

  /** Deux personnes peuvent animer : la seconde n’écrase pas le minuteur que l’autre vient de lancer ou de reprendre. */
  function requireSeenPhase(boardId, { expectedPhaseToken }, time) {
    const { endsAt, timerToken, pauseToken } = readTimer(boardId);
    const token = endsAt === null ? pauseToken : endsAt > time ? timerToken : undefined;
    if (expectedPhaseToken !== undefined && token && token !== expectedPhaseToken) throw timerChanged();
  }

  function apply(boardId, userId, input) {
    const time = Date.now();
    switch (input.action) {
      case 'timer-start':
        requireSeenPhase(boardId, input, time);
        statement.startTimer.run(boardId, time + input.durationSeconds * 1000, input.durationSeconds);
        break;
      case 'timer-extend': {
        const timer = readTimer(boardId);
        const { seconds = timerExtensionSeconds, expectedPauseToken } = input;
        if (expectedPauseToken !== undefined ? timer.pauseToken !== expectedPauseToken : timer.endsAt !== input.expectedEndsAt || timer.endsAt <= time
            || (input.expectedTimerToken !== undefined && timer.timerToken !== input.expectedTimerToken)) {
          throw timerChanged();
        }
        const duration = timer.durationSeconds + seconds;
        const endsAt = timer.endsAt + seconds * 1000;
        if (duration > timerMaximumSeconds || expectedPauseToken === undefined && endsAt > time + timerMaximumSeconds * 1000) {
          throw new RequestError(409, 'workshop_timer_limit', 'Cet ajout dépasserait la durée maximale de deux heures.');
        }
        if (expectedPauseToken !== undefined) {
          // La durée totale change avec le temps qui reste ; la pause continue sous un nouveau jeton.
          statement.startTimer.run(boardId, null, duration);
          statement.pauseTimer.run(boardId, randomUUID(), timer.pausedRemainingMs + seconds * 1000);
          break;
        }
        statement.startTimer.run(boardId, endsAt, duration);
        break;
      }
      case 'timer-pause': {
        const timer = readTimer(boardId);
        if (!timer.timerToken || timer.timerToken !== input.expectedTimerToken || timer.endsAt !== input.expectedEndsAt || timer.endsAt <= time) {
          throw timerChanged();
        }
        const remaining = Math.min(timer.endsAt - time, timer.durationSeconds * 1000);
        // Existing clients update the same timer row, which clears any prior pause.
        statement.stopTimer.run(boardId);
        statement.pauseTimer.run(boardId, randomUUID(), remaining);
        break;
      }
      case 'timer-resume': {
        const timer = readTimer(boardId);
        if (timer.pauseToken !== input.expectedPauseToken) throw timerChanged();
        statement.startTimer.run(boardId, time + timer.pausedRemainingMs, timer.durationSeconds);
        break;
      }
      case 'timer-stop':
        requireSeenPhase(boardId, input, time);
        statement.stopTimer.run(boardId);
        break;
      case 'timer-sound':
        facilitation.saveTimerSound(boardId, input.sound);
        break;
      case 'vote-start': {
        const previous = statement.latestPoll.get(boardId);
        if (previous?.closed_at === null) throw new RequestError(409, 'vote_open', 'Fermez le vote ouvert avant d’en lancer un autre.');
        const id = randomUUID();
        statement.startPoll.run(id, boardId, input.title, time);
        for (const [position, label] of input.options.entries()) statement.insertOption.run(id, randomUUID(), position, label);
        break;
      }
      case 'vote-cast': {
        const poll = statement.latestPoll.get(boardId);
        if (!poll || poll.closed_at !== null) throw new RequestError(409, 'vote_closed', 'Ce vote est fermé.');
        if (!statement.selectedOption.get(poll.id, input.optionId)) throw invalid('Choix introuvable dans ce vote.');
        statement.upsertBallot.run(poll.id, userId, input.optionId);
        break;
      }
      case 'vote-close': {
        const poll = statement.latestPoll.get(boardId);
        if (input.expectedVoteId !== undefined && poll?.id !== input.expectedVoteId) {
          throw new RequestError(409, 'vote_changed', 'Une autre question a été lancée. Vérifiez-la avant de la fermer.');
        }
        if (poll) statement.closePoll.run(time, poll.id);
        break;
      }
    }
  }

  return {
    liveTimer(boardId) {
      return liveWorkshopTimer(readTimer(boardId));
    },
    read(boardId, userId, principal, pauseSupported) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, undefined, principal);
        return state(boardId, userId, pauseSupported, facilitation.canFacilitate(board, userId));
      }, 'DEFERRED');
    },
    change(boardId, userId, input, principal, pauseSupported) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, undefined, principal);
        rateLimit(userId);
        const facilitates = facilitation.canFacilitate(board, userId);
        if (!facilitates && input.action !== 'vote-cast') {
          throw new RequestError(403, 'forbidden', 'Seules les personnes qui animent le tableau peuvent faire cela.');
        }
        apply(boardId, userId, input);
        return state(boardId, userId, pauseSupported, facilitates);
      });
    },
  };
}
