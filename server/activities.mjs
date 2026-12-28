import { createHash } from 'node:crypto';
import { activityAudienceSchema } from './activity-audience.mjs';
import { migratePollStorage } from './activity-poll-migration.mjs';
import { runTransaction } from './database.mjs';
import { coordinate, identifier, invalid, requireRecord, RequestError } from './validation.mjs';
import { named, phrase } from './phrase.mjs';

const activitiesTable = (table) => `
  CREATE TABLE ${table} (
    ordinal INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    id TEXT NOT NULL CHECK (length(id) = 36),
    kind TEXT NOT NULL CHECK (kind IN ('scale', 'text', 'words', 'rank', 'matrix', 'quiz', 'poll')),
    prompt TEXT NOT NULL,
    settings TEXT NOT NULL CHECK (json_valid(settings) AND json_type(settings) = 'object'),
    opened_at INTEGER NOT NULL,
    closed_at INTEGER,
    results TEXT CHECK (results IS NULL OR (json_valid(results) AND json_type(results) = 'object')),
    correct_option INTEGER,
    quiz_started_by TEXT,
    UNIQUE (board_id, id),
    CHECK ((closed_at IS NULL) = (results IS NULL)),
    CHECK (CASE WHEN kind = 'quiz' THEN
      correct_option IS NOT NULL AND json_type(settings, '$.correctOption') IS NULL
      AND json_type(settings, '$.options') IS 'array' AND json_array_length(settings, '$.options') BETWEEN 2 AND 8
      AND correct_option BETWEEN 1 AND json_array_length(settings, '$.options')
      AND (results IS NULL OR (json_type(results, '$.correctOption') IS 'integer'
        AND json_extract(results, '$.correctOption') = correct_option AND json_type(results, '$.correctCount') IS 'integer'))
      ELSE correct_option IS NULL END),
    CHECK (kind <> 'matrix' OR results IS NULL OR json_type(results, '$.matrix') IS 'array'),
    CHECK (kind <> 'poll' OR (
      json_type(settings, '$.options') IS 'array' AND json_array_length(settings, '$.options') BETWEEN 2 AND 20
      AND json_type(settings, '$.maxSelections') IS 'integer'
      AND json_extract(settings, '$.maxSelections') BETWEEN 1 AND json_array_length(settings, '$.options')
      AND (results IS NULL OR (
        json_type(results, '$.responseCount') IS 'integer' AND json_extract(results, '$.responseCount') >= 0
        AND json_type(results, '$.selectionCount') IS 'integer'
        AND json_extract(results, '$.selectionCount') BETWEEN json_extract(results, '$.responseCount')
          AND json_extract(results, '$.responseCount') * json_extract(settings, '$.maxSelections')
        AND json_type(results, '$.entries') IS 'array'
        AND json_array_length(results, '$.entries') = json_array_length(settings, '$.options')
      ))
    )),
    CHECK ((kind = 'quiz') = (quiz_started_by IS NOT NULL))
  ) STRICT;
`;

const activityIndexes = `
  CREATE INDEX IF NOT EXISTS board_activities_latest ON board_activities(board_id, ordinal DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS board_activities_one_active ON board_activities(board_id) WHERE closed_at IS NULL;
`;

const responsesTable = (table, activities) => `
  CREATE TABLE ${table} (
    ordinal INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL,
    activity_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version > 0),
    value TEXT NOT NULL CHECK (json_valid(value)),
    UNIQUE (board_id, activity_id, user_id),
    FOREIGN KEY (board_id, activity_id) REFERENCES ${activities}(board_id, id) ON DELETE CASCADE
  ) STRICT;
`;

const ballotGuard = (name, action, table = 'board_activity_responses') => `
  CREATE TRIGGER IF NOT EXISTS board_activity_typed_ballot_${name}
  BEFORE ${action} ON ${table}
  WHEN EXISTS (
    SELECT 1 FROM board_activities activity
    WHERE activity.board_id = NEW.board_id AND activity.id = NEW.activity_id AND activity.kind IN ('quiz', 'matrix', 'poll')
    AND (CASE
      WHEN json_valid(NEW.value) IS NOT 1 THEN 0
      WHEN activity.kind = 'quiz' THEN
        json_type(NEW.value) IS 'integer'
        AND json_extract(NEW.value, '$') BETWEEN 1 AND json_array_length(activity.settings, '$.options')
      WHEN activity.kind = 'poll' THEN
        json_type(NEW.value) IS 'object'
        AND (SELECT count(*) FROM json_each(NEW.value)) = 1
        AND json_type(NEW.value, '$.choices') IS 'array'
        AND json_array_length(NEW.value, '$.choices') BETWEEN 1 AND json_extract(activity.settings, '$.maxSelections')
        AND json_array_length(NEW.value, '$.choices') = (
          SELECT count(DISTINCT choice.value) FROM json_each(NEW.value, '$.choices') choice
          WHERE choice.type = 'integer' AND choice.value BETWEEN 1 AND json_array_length(activity.settings, '$.options')
        )
      ELSE
        json_type(NEW.value) IS 'object'
        AND (SELECT count(*) FROM json_each(NEW.value)) = 2
        AND json_type(NEW.value, '$.row') IS 'integer'
        AND json_type(NEW.value, '$.column') IS 'integer'
        AND json_extract(NEW.value, '$.row') BETWEEN 0 AND (json_array_length(activity.settings, '$.rows') - 1)
        AND json_extract(NEW.value, '$.column') BETWEEN 0 AND (json_array_length(activity.settings, '$.columns') - 1)
    END) IS NOT TRUE
  )
  BEGIN
    SELECT RAISE(ABORT, 'Invalid activity ballot type');
  END;
`;

const ballotGuards = ballotGuard('insert', 'INSERT') + ballotGuard('update', 'UPDATE OF board_id, activity_id, value');

const guestResponsesTable = (table, activities) => `
  CREATE TABLE ${table} (
    ordinal INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL,
    activity_id TEXT NOT NULL,
    participant_id TEXT NOT NULL CHECK (length(participant_id) = 36),
    version INTEGER NOT NULL CHECK (version > 0),
    value TEXT NOT NULL CHECK (json_valid(value)),
    UNIQUE (board_id, activity_id, participant_id),
    FOREIGN KEY (board_id, activity_id) REFERENCES ${activities}(board_id, id) ON DELETE CASCADE
  ) STRICT;
`;

const guestBallotsSchema = `
  ${guestResponsesTable('IF NOT EXISTS board_activity_guest_responses', 'board_activities')}
  ${ballotGuard('guest_insert', 'INSERT', 'board_activity_guest_responses')}
  ${ballotGuard('guest_update', 'UPDATE OF board_id, activity_id, value', 'board_activity_guest_responses')}
  CREATE TRIGGER IF NOT EXISTS board_activity_close_guest_count
  BEFORE UPDATE OF closed_at ON board_activities
  WHEN OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM board_activity_guest_responses WHERE board_id = OLD.board_id AND activity_id = OLD.id
  ) AND (
    json_type(NEW.results, '$.responseCount') IS NOT 'integer' OR
    json_extract(NEW.results, '$.responseCount') <> (
      (SELECT count(*) FROM board_activity_responses WHERE board_id = OLD.board_id AND activity_id = OLD.id) +
      (SELECT count(*) FROM board_activity_guest_responses WHERE board_id = OLD.board_id AND activity_id = OLD.id)
    )
  )
  BEGIN
    SELECT RAISE(ABORT, 'Activity closure must count guest responses');
  END;
`;

export const activitiesSchema = `
  ${activitiesTable('IF NOT EXISTS board_activities')}
  ${activityIndexes}
  ${responsesTable('IF NOT EXISTS board_activity_responses', 'board_activities')}
  CREATE TABLE IF NOT EXISTS discarded_board_activities (
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    id TEXT NOT NULL CHECK (length(id) = 36),
    opening_hash TEXT NOT NULL CHECK (length(opening_hash) = 64),
    quiz_started_by TEXT,
    PRIMARY KEY (board_id, id)
  ) STRICT, WITHOUT ROWID;
`;

export function migrateActivities(db) {
  const columns = db.prepare("PRAGMA table_info('board_activities')");
  const receiptColumns = db.prepare("PRAGMA table_info('discarded_board_activities')");
  const needsUpgrade = () => !columns.all().some(column => column.name === 'correct_option');
  if (!needsUpgrade()) {
    migratePollStorage(db, { activitiesTable, responsesTable, guestResponsesTable, activityIndexes, ballotGuards, guestBallotsSchema, activityAudienceSchema });
    db.exec(ballotGuards + guestBallotsSchema);
    return;
  }
  runTransaction(db, () => {
    if (needsUpgrade()) {
      // Copy the dependent table first, then replace the pair without disabling foreign keys.
      db.exec(`
        ${activitiesTable('board_activities_upgrade')}
        ${responsesTable('board_activity_responses_upgrade', 'board_activities_upgrade')}
        INSERT INTO board_activities_upgrade (ordinal, board_id, id, kind, prompt, settings, opened_at, closed_at, results)
          SELECT ordinal, board_id, id, kind, prompt, settings, opened_at, closed_at, results FROM board_activities;
        INSERT INTO board_activity_responses_upgrade (ordinal, board_id, activity_id, user_id, version, value)
          SELECT ordinal, board_id, activity_id, user_id, version, value FROM board_activity_responses;
        DROP TABLE board_activity_responses;
        DROP TABLE board_activities;
        ALTER TABLE board_activities_upgrade RENAME TO board_activities;
        ALTER TABLE board_activity_responses_upgrade RENAME TO board_activity_responses;
        ${activityIndexes}
      `);
      if (!receiptColumns.all().some(column => column.name === 'quiz_started_by')) {
        db.exec('ALTER TABLE discarded_board_activities ADD COLUMN quiz_started_by TEXT');
      }
      if (db.prepare("PRAGMA foreign_key_check('board_activity_responses')").get()) throw new Error('Activity migration violated foreign keys');
    }
    db.exec(ballotGuards + guestBallotsSchema);
  });
}

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const unsafeControls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e]/u;
const responderLimit = 2000;
const resultEntryLimit = 100;
const canModerate = role => role === 'owner' || role === 'editor';
const conflict = (code, message) => new RequestError(409, code, message);
const changedActivity = () => conflict('activity_changed', 'Cette activité a changé. Rouvrez l’atelier.');
const usedActivityId = () => conflict('activity_id_conflict', 'Cet identifiant désigne une autre activité.');
const foldedKey = value => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/gu, ' ').trim();
const lexical = (left, right) => left < right ? -1 : left > right ? 1 : 0;
export function openingHash(kind, prompt, settings, correctOption = null) {
  const openingSettings = correctOption === null ? settings : JSON.stringify({ ...JSON.parse(settings), correctOption });
  return createHash('sha256').update(JSON.stringify([kind, prompt, openingSettings])).digest('hex');
}

function exact(value, ...fields) {
  const record = requireRecord(value);
  if (Object.keys(record).length !== fields.length || fields.some(field => !Object.hasOwn(record, field))) {
    throw invalid('Données d’activité invalides.');
  }
  return record;
}

export function activityExportInput(activityId, input) {
  const { format, requestId, draftScope, x, y } = exact(input, 'format', 'requestId', 'draftScope', 'x', 'y');
  if (!uuid.test(activityId) || (format !== 'table' && format !== 'notes') || typeof requestId !== 'string' || !uuid.test(requestId)) {
    throw invalid('Données d’insertion d’activité invalides.');
  }
  return { activityId: activityId.toLowerCase(), format, requestId: requestId.toLowerCase(), draftScope: identifier(draftScope), x: coordinate(x), y: coordinate(y) };
}

export function plainText(value, limit, label) {
  const message = phrase('{label} doit contenir entre 1 et {max} caractères de texte.', { label: named(label), max: limit });
  if (typeof value !== 'string' || !value.isWellFormed() || unsafeControls.test(value)) throw invalid(message);
  const text = value.replace(/\r\n?/gu, '\n').trim().normalize('NFC');
  if (!text || text.length > limit) throw invalid(message);
  return text;
}

function normalizeWords(values) {
  const words = new Map();
  for (const input of values) {
    const label = plainText(input, 32, 'Chaque mot');
    const key = foldedKey(label);
    if (!key) throw invalid('Un mot doit contenir du texte.');
    if (!words.has(key)) words.set(key, label);
  }
  return Array.from(words.values());
}

function distinctLabels(values, maximum, itemLabel, boundsMessage, duplicateMessage) {
  if (!Array.isArray(values) || values.length < 2 || values.length > maximum) throw invalid(boundsMessage);
  const labels = Array.from(values, value => plainText(value, 80, itemLabel));
  const keys = labels.map(foldedKey);
  if (keys.includes('') || new Set(keys).size !== labels.length) throw invalid(duplicateMessage);
  return labels;
}

function settingsFor(kind, settings) {
  switch (kind) {
    case 'scale': {
      const { minLabel, maxLabel, steps } = exact(settings, 'minLabel', 'maxLabel', 'steps');
      if (!Number.isSafeInteger(steps) || steps < 2 || steps > 10) throw invalid('L’échelle doit contenir de 2 à 10 niveaux.');
      return { minLabel: plainText(minLabel, 64, 'Le premier libellé'), maxLabel: plainText(maxLabel, 64, 'Le dernier libellé'), steps };
    }
    case 'text':
    case 'words':
      exact(settings);
      return {};
    case 'rank': {
      const { options } = exact(settings, 'options');
      return { options: distinctLabels(options, 8, 'Chaque choix', 'Proposez de 2 à 8 choix à classer.', 'Les choix doivent être différents.') };
    }
    case 'matrix': {
      const { rows, columns } = exact(settings, 'rows', 'columns');
      return {
        rows: distinctLabels(rows, 6, 'Chaque ligne', 'Proposez de 2 à 6 lignes.', 'Les lignes doivent être différentes.'),
        columns: distinctLabels(columns, 6, 'Chaque colonne', 'Proposez de 2 à 6 colonnes.', 'Les colonnes doivent être différentes.'),
      };
    }
    case 'quiz': {
      const { options, correctOption } = exact(settings, 'options', 'correctOption');
      const labels = distinctLabels(options, 8, 'Chaque choix', 'Proposez de 2 à 8 choix pour le quiz.', 'Les choix doivent être différents.');
      if (!Number.isSafeInteger(correctOption) || correctOption < 1 || correctOption > labels.length) {
        throw invalid('Sélectionnez le bon choix du quiz.');
      }
      return { options: labels, correctOption };
    }
    case 'poll': {
      const { options, maxSelections } = exact(settings, 'options', 'maxSelections');
      const labels = distinctLabels(options, 20, 'Chaque choix', 'Proposez de 2 à 20 choix pour le sondage.', 'Les choix doivent être différents.');
      if (!Number.isSafeInteger(maxSelections) || maxSelections < 1 || maxSelections > labels.length) {
        throw invalid('Le nombre maximal de choix doit être compris entre 1 et le nombre d’options.');
      }
      return { options: labels, maxSelections };
    }
    default:
      throw invalid('Type d’activité inconnu.');
  }
}

function answerValue(input) {
  if (typeof input === 'string') return plainText(input, 500, 'La réponse');
  if (Number.isSafeInteger(input) && input >= 1 && input <= 10) return input;
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    if (Object.hasOwn(input, 'choices')) {
      const { choices } = exact(input, 'choices');
      if (!Array.isArray(choices) || !choices.length || choices.length > 20) throw invalid('Sélection de sondage invalide.');
      const selected = Array.from(choices);
      if (selected.some(value => !Number.isSafeInteger(value) || value < 1 || value > 20)
          || new Set(selected).size !== selected.length) throw invalid('Sélection de sondage invalide.');
      return { choices: selected.sort((left, right) => left - right) };
    }
    const { row, column } = exact(input, 'row', 'column');
    if (Number.isSafeInteger(row) && row >= 0 && row < 6 && Number.isSafeInteger(column) && column >= 0 && column < 6) {
      return { row, column };
    }
  }
  if (Array.isArray(input) && input.length > 0 && input.length <= 8) {
    const values = Array.from(input);
    if (values.length <= 3 && values.every(value => typeof value === 'string')) return normalizeWords(values);
    if (values.length >= 2 && values.every(value => Number.isSafeInteger(value) && value >= 0 && value < values.length)
      && new Set(values).size === values.length) return values;
  }
  throw invalid('Réponse d’activité invalide.');
}

export function activityAction(input) {
  const { action, id } = requireRecord(input);
  if (typeof id !== 'string' || !uuid.test(id)) throw invalid('Identifiant d’activité invalide.');
  const activityId = id.toLowerCase();
  switch (action) {
    case 'start':
      exact(input, 'action', 'id', 'kind', 'prompt', 'settings');
      return { action, id: activityId, kind: input.kind, prompt: plainText(input.prompt, 180, 'La question'),
        settings: settingsFor(input.kind, input.settings) };
    case 'answer':
      exact(input, 'action', 'id', 'expectedResponseVersion', 'value');
      if (!Number.isSafeInteger(input.expectedResponseVersion) || input.expectedResponseVersion < 0) throw invalid('Version de réponse invalide.');
      return { action, id: activityId, expectedResponseVersion: input.expectedResponseVersion, value: answerValue(input.value) };
    case 'close':
      exact(input, 'action', 'id');
      return { action, id: activityId };
    default:
      throw invalid('Action d’activité inconnue.');
  }
}

export function activityHistoryQuery(params) {
  const limits = params.getAll('limit');
  const cursors = params.getAll('before');
  if ([...params.keys()].some(key => key !== 'limit' && key !== 'before') || limits.length > 1 || cursors.length > 1 ||
      (limits.length && (!/^[1-9][0-9]?$/u.test(limits[0]) || Number(limits[0]) > 30)) || (cursors.length && !uuid.test(cursors[0]))) {
    throw invalid('Filtres de l’historique des activités invalides.');
  }
  return { limit: limits.length ? Number(limits[0]) : 20, before: cursors[0]?.toLowerCase() ?? null };
}

function validateAnswer(kind, settings, value) {
  let valid;
  switch (kind) {
    case 'scale': valid = typeof value === 'number' && value <= settings.steps; break;
    case 'text': valid = typeof value === 'string'; break;
    case 'words': valid = Array.isArray(value) && typeof value[0] === 'string'; break;
    case 'rank': valid = Array.isArray(value) && typeof value[0] === 'number' && value.length === settings.options.length; break;
    case 'matrix': valid = Boolean(value) && value.row < settings.rows.length && value.column < settings.columns.length; break;
    case 'quiz': valid = typeof value === 'number' && value <= settings.options.length; break;
    case 'poll': valid = Array.isArray(value?.choices) && value.choices.length <= settings.maxSelections
      && value.choices.at(-1) <= settings.options.length; break;
  }
  if (!valid) throw invalid('La réponse ne correspond pas à cette activité.');
}

function tally(kind, settings, values, correctOption) {
  const responseCount = values.length;
  if (kind === 'scale') {
    const entries = Array.from({ length: settings.steps }, (_, index) => ({ label: String(index + 1), count: 0 }));
    let total = 0;
    for (const value of values) { entries[value - 1].count++; total += value; }
    return { responseCount, entries, average: responseCount ? total / responseCount : null };
  }
  if (kind === 'rank') {
    const entries = settings.options.map(label => ({ label, count: 0 }));
    for (const ranking of values) {
      ranking.forEach((option, position) => { entries[option].count += entries.length - position - 1; });
    }
    return { responseCount, entries: entries.sort((left, right) => right.count - left.count) };
  }
  if (kind === 'matrix') {
    const matrix = settings.rows.map(() => settings.columns.map(() => 0));
    for (const { row, column } of values) matrix[row][column]++;
    return { responseCount, entries: [], matrix };
  }
  if (kind === 'quiz') {
    const entries = settings.options.map(label => ({ label, count: 0 }));
    for (const option of values) entries[option - 1].count++;
    return { responseCount, entries, correctOption, correctCount: entries[correctOption - 1].count };
  }
  if (kind === 'poll') {
    const entries = settings.options.map(label => ({ label, count: 0 }));
    let selectionCount = 0;
    for (const { choices } of values) {
      for (const choice of choices) entries[choice - 1].count++;
      selectionCount += choices.length;
    }
    return { responseCount, selectionCount, entries };
  }

  const entries = new Map();
  for (const value of values) {
    for (const label of kind === 'words' ? value : [value]) {
      const key = kind === 'words' ? foldedKey(label) : label;
      const entry = entries.get(key);
      if (entry) entry.count++;
      else entries.set(key, { label, count: 1 });
    }
  }
  const omitted = Math.max(0, entries.size - resultEntryLimit);
  return { responseCount, entries: [...entries.values()]
    .sort((left, right) => right.count - left.count || lexical(left.label, right.label)).slice(0, resultEntryLimit),
  ...(omitted && { omittedEntryCount: omitted }) };
}

export function createActivities(db, requireBoard, transaction, quizTiming, guestRanking) {
  const columns = 'id, kind, prompt, settings, opened_at, closed_at, results, correct_option, quiz_started_by';
  // Une session de vote occupe la même table : elle réserve l’activité ouverte, mais ne se lit que par server/voting.mjs.
  const ordinary = "AND json_type(settings, '$.voting') IS NULL";
  const newest = db.prepare(`SELECT ${columns} FROM board_activities WHERE board_id = ? ORDER BY ordinal DESC LIMIT 1`);
  const latest = db.prepare(`SELECT ${columns} FROM board_activities WHERE board_id = ? ${ordinary} ORDER BY ordinal DESC LIMIT 1`);
  const byRound = db.prepare(`SELECT ${columns} FROM board_activities WHERE board_id = ? AND id = ? ${ordinary}`);
  const openAudienceRound = db.prepare(`SELECT 1 FROM board_activities WHERE board_id = ? AND id = ? AND closed_at IS NULL ${ordinary}`);
  const closedAudienceRound = db.prepare(`SELECT 1 FROM board_activities WHERE board_id = ? AND id = ? AND closed_at IS NOT NULL ${ordinary}`);
  const historyRows = `SELECT id, kind, prompt, opened_at AS openedAt, closed_at AS closedAt,
    json_extract(results, '$.responseCount') AS responseCount FROM board_activities WHERE board_id = ? AND closed_at IS NOT NULL ${ordinary}`;
  const newestHistory = db.prepare(`${historyRows} ORDER BY ordinal DESC LIMIT ?`);
  const olderHistory = db.prepare(`${historyRows} AND ordinal < ? ORDER BY ordinal DESC LIMIT ?`);
  const historyCursor = db.prepare(`SELECT ordinal FROM board_activities WHERE board_id = ? AND id = ? AND closed_at IS NOT NULL ${ordinary}`);
  const byId = db.prepare('SELECT kind, prompt, settings, correct_option, quiz_started_by FROM board_activities WHERE board_id = ? AND id = ?');
  const forExport = db.prepare(`SELECT id, kind, prompt, settings, closed_at, results FROM board_activities WHERE board_id = ? AND id = ? ${ordinary}`);
  const discarded = db.prepare('SELECT opening_hash, quiz_started_by FROM discarded_board_activities WHERE board_id = ? AND id = ?');
  const start = db.prepare(`INSERT INTO board_activities (board_id, id, kind, prompt, settings, opened_at, correct_option, quiz_started_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const close = db.prepare('UPDATE board_activities SET closed_at = ?, results = ? WHERE board_id = ? AND id = ? AND closed_at IS NULL');
  function ballots(table, participant, ranking) {
    const ballotSql = `INSERT INTO ${table} (board_id, activity_id, ${participant}, version, value) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(board_id, activity_id, ${participant}) DO UPDATE SET version = excluded.version, value = excluded.value`;
    const answer = db.prepare(ballotSql);
    return {
      own: db.prepare(`SELECT version, value FROM ${table} WHERE board_id = ? AND activity_id = ? AND ${participant} = ?`),
      answer,
      answerWithRanking: ranking?.prepareGuestAnswer(ballotSql),
      values: db.prepare(`SELECT value FROM ${table} WHERE board_id = ? AND activity_id = ? ORDER BY ordinal`),
      count: db.prepare(`SELECT count(*) AS total FROM ${table} WHERE board_id = ? AND activity_id = ?`),
    };
  }
  const members = ballots('board_activity_responses', 'user_id');
  const guests = ballots('board_activity_guest_responses', 'participant_id', guestRanking);
  const rememberDiscarded = db.prepare('INSERT INTO discarded_board_activities (board_id, id, opening_hash, quiz_started_by) VALUES (?, ?, ?, ?)');
  const discard = db.prepare('DELETE FROM board_activities WHERE board_id = ? AND closed_at IS NULL');

  function state(boardId, participantId, row, responses) {
    if (!row) return { activity: null };
    const response = responses.own.get(boardId, row.id, participantId);
    const round = row.kind === 'quiz' && row.closed_at === null ? quizTiming?.read(boardId, row.id, responses === members) : null;
    return { activity: {
      id: row.id, kind: row.kind, prompt: row.prompt, settings: JSON.parse(row.settings),
      active: row.closed_at === null, openedAt: row.opened_at, closedAt: row.closed_at,
      myResponse: response ? { version: response.version, value: JSON.parse(response.value) } : null,
      results: row.results === null ? null : JSON.parse(row.results),
      ...round,
    } };
  }

  function open(boardId, userId, input, allowExisting = true) {
    const { correctOption = null, ...publicSettings } = input.settings;
    const settings = JSON.stringify(publicSettings);
    const previous = byId.get(boardId, input.id);
    if (previous) {
      if (!allowExisting) throw usedActivityId();
      if (previous.quiz_started_by !== null && previous.quiz_started_by !== userId) throw usedActivityId();
      if (previous.kind !== input.kind || previous.prompt !== input.prompt || previous.settings !== settings || previous.correct_option !== correctOption) {
        throw usedActivityId();
      }
      return;
    }
    const retired = discarded.get(boardId, input.id);
    if (retired) {
      if (!allowExisting) throw usedActivityId();
      if (retired.quiz_started_by !== null && retired.quiz_started_by !== userId) throw usedActivityId();
      if (retired.opening_hash !== openingHash(input.kind, input.prompt, settings, correctOption)) throw usedActivityId();
      return;
    }
    const current = newest.get(boardId);
    if (current?.closed_at === null && JSON.parse(current.settings).voting) {
      throw conflict('voting_open', 'Un vote est en cours sur ce tableau. Terminez-le avant de lancer une activité.');
    }
    if (current?.closed_at === null) throw conflict('activity_open', 'Fermez l’activité ouverte avant d’en lancer une autre.');
    start.run(boardId, input.id, input.kind, input.prompt, settings, Date.now(), correctOption, input.kind === 'quiz' ? userId : null);
  }

  function respond(boardId, participantId, current, input, responses, audienceId) {
    const settings = JSON.parse(current.settings);
    validateAnswer(current.kind, settings, input.value);
    const previous = responses.own.get(boardId, current.id, participantId);
    const version = previous?.version ?? 0;
    const value = JSON.stringify(input.value);
    if (previous?.value === value && input.expectedResponseVersion === version - 1) return;
    if (current.closed_at !== null) throw conflict('activity_closed', 'Cette activité est fermée.');
    const timing = current.kind === 'quiz' ? quizTiming : null;
    timing?.requireBeforeDeadline(boardId, current.id);
    if (input.expectedResponseVersion !== version) throw conflict('activity_response_changed', 'Votre réponse a changé. Relisez-la avant de réessayer.');
    if (previous?.value === value) return;
    if (!previous && members.count.get(boardId, current.id).total + guests.count.get(boardId, current.id).total >= responderLimit) {
      throw conflict('activity_response_limit', 'Cette activité a atteint la limite de 2 000 répondants.');
    }
    const write = () => {
      if (timing && audienceId && responses.answerWithRanking) {
        return responses.answerWithRanking(boardId, current.id, participantId, version + 1, value, audienceId);
      }
      return responses.answer.run(boardId, current.id, participantId, version + 1, value);
    };
    if (timing) timing.write(write);
    else write();
  }

  return {
    startPresentationQuiz(boardId, userId, input, replay) {
      if (!db.isTransaction) throw new Error('Presentation quiz requires an activity transaction.');
      open(boardId, userId, input, replay);
    },
    readPresentationRound(boardId, activityId, userId) {
      const round = byRound.get(boardId, activityId);
      return state(boardId, userId, round?.kind === 'quiz' ? round : undefined, members);
    },
    closedResult(boardId, activityId) {
      const row = forExport.get(boardId, activityId);
      if (!row) throw changedActivity();
      if (row.closed_at === null || row.results === null) {
        throw conflict('activity_open', 'Clôturez l’activité avant d’en ajouter les résultats au tableau.');
      }
      return { id: row.id, kind: row.kind, prompt: row.prompt, settings: JSON.parse(row.settings), results: JSON.parse(row.results) };
    },
    read(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        return state(boardId, userId, latest.get(boardId), members);
      }, 'DEFERRED');
    },
    history(boardId, userId, { limit, before }, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        const cursor = before && historyCursor.get(boardId, before);
        if (before && !cursor) throw invalid('Position de l’historique invalide.');
        const rows = cursor ? olderHistory.all(boardId, cursor.ordinal, limit + 1) : newestHistory.all(boardId, limit + 1);
        const entries = rows.slice(0, limit);
        return { entries, nextBefore: rows.length > limit ? entries.at(-1).id : null };
      }, 'DEFERRED');
    },
    readClosed(boardId, userId, activityId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        const row = byRound.get(boardId, activityId);
        if (!row || row.closed_at === null) throw new RequestError(404, 'activity_not_found', 'Activité clôturée introuvable.');
        return state(boardId, userId, row, members);
      }, 'DEFERRED');
    },
    /** `changed` : appelé si une activité s’ouvre ou se clôt vraiment ; une demande rejouée ne change rien. */
    change(boardId, userId, input, principal, changed = () => {}) {
      return transaction(() => {
        requireBoard(boardId, userId, input.action === 'answer' ? undefined : canModerate, principal);
        const current = latest.get(boardId);
        if (input.action === 'start') open(boardId, userId, input);
        else {
          if (current?.id !== input.id) throw changedActivity();
          if (input.action === 'answer') respond(boardId, userId, current, input, members);
          if (input.action === 'close' && current.closed_at === null) {
            const responses = [...members.values.all(boardId, current.id), ...guests.values.all(boardId, current.id)];
            const results = tally(current.kind, JSON.parse(current.settings), responses.map(row => JSON.parse(row.value)), current.correct_option);
            close.run(Math.max(Date.now(), current.opened_at), JSON.stringify(results), boardId, current.id);
          }
        }
        const now = latest.get(boardId);
        if (now?.id !== current?.id || (now?.closed_at === null) !== (current?.closed_at === null)) changed();
        return state(boardId, userId, now, members);
      });
    },
    audienceOpen: (boardId, activityId) => Boolean(openAudienceRound.get(boardId, activityId)),
    audienceClosed: (boardId, activityId) => Boolean(closedAudienceRound.get(boardId, activityId)),
    readAudience(boardId, activityId, participantId) {
      return state(boardId, participantId, byRound.get(boardId, activityId), guests);
    },
    answerAudience(boardId, activityId, participantId, input, audienceId) {
      const current = byRound.get(boardId, activityId);
      if (!current || input.action !== 'answer' || current.id !== input.id) throw changedActivity();
      respond(boardId, participantId, current, input, guests, audienceId);
      return state(boardId, participantId, current, guests);
    },
    discardActive(boardId) {
      const current = newest.get(boardId);
      if (current?.closed_at !== null) return false;
      rememberDiscarded.run(boardId, current.id,
        openingHash(current.kind, current.prompt, current.settings, current.correct_option), current.quiz_started_by);
      return discard.run(boardId).changes > 0;
    },
  };
}
