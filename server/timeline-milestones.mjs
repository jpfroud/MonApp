import { calendarDateInput, identifier, invalid, requireRecord, RequestError } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const timelineMilestoneBodyLimit = 32 * 1024;
export const maximumTimelineMilestones = 50;
const colors = new Set(['teal', 'blue', 'amber', 'violet', 'red', 'neutral']);
const milestoneId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const requestFields = ['expectedVersion', 'draftScope', 'milestones'];
const milestoneFields = ['id', 'date', 'title', 'color'];
const empty = '[]';

export const timelineMilestoneSchema = `
  CREATE TABLE IF NOT EXISTS board_timeline_milestones (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version > 0),
    milestones TEXT NOT NULL CHECK (json_valid(milestones) AND json_type(milestones) = 'array'
      AND json_array_length(milestones) <= ${maximumTimelineMilestones})
  ) STRICT, WITHOUT ROWID;
`;

function exactFields(value, fields, message) {
  const record = requireRecord(value);
  if (Object.keys(record).length !== fields.length || fields.some(key => !Object.hasOwn(record, key))) throw invalid(message);
  return record;
}

function milestoneTitle(value) {
  const invalidTitle = () => invalid('Le titre du jalon doit tenir sur une ligne de 120 caractères maximum.');
  if (typeof value !== 'string' || !value.isWellFormed() || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)) throw invalidTitle();
  const title = value.normalize('NFC').trim();
  if (title.length > 120 || /^[\s\p{Default_Ignorable_Code_Point}]*$/u.test(title)) throw invalidTitle();
  return title;
}

export function timelineMilestoneList(milestones) {
  if (!Array.isArray(milestones) || milestones.length > maximumTimelineMilestones) throw invalid('La chronologie accepte au plus 50 jalons.');
  const ids = new Set();
  const canonical = Array.from(milestones, item => {
    const { id, date, title, color } = exactFields(item, milestoneFields, 'Jalon invalide.');
    if (typeof id !== 'string' || !milestoneId.test(id) || ids.has(id)) throw invalid('Identifiant de jalon invalide ou dupliqué.');
    if (!colors.has(color)) throw invalid('Couleur de jalon inconnue.');
    ids.add(id);
    return { id, date: calendarDateInput(date, phrase('Date du jalon invalide.')), title: milestoneTitle(title), color };
  });
  return canonical.sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id));
}

export function timelineMilestonesInput(value) {
  const { expectedVersion, draftScope, milestones } = exactFields(value, requestFields, 'Modification des jalons invalide.');
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) throw invalid('Version des jalons invalide.');
  const canonical = timelineMilestoneList(milestones);
  return { expectedVersion, draftScope: identifier(draftScope), milestones: canonical };
}

export function createTimelineMilestones(db, { transaction, requireBoard, requireWriteBoard }) {
  const select = db.prepare('SELECT version, milestones FROM board_timeline_milestones WHERE board_id = ?');
  const save = db.prepare(`INSERT INTO board_timeline_milestones (board_id, version, milestones) VALUES (?, ?, ?)
    ON CONFLICT (board_id) DO UPDATE SET version = excluded.version, milestones = excluded.milestones`);
  const seed = db.prepare('INSERT INTO board_timeline_milestones (board_id, version, milestones) VALUES (?, 1, ?)');

  function capture(boardId) {
    if (!db.isTransaction) throw new Error('La capture des jalons exige une transaction SQLite.');
    return select.get(boardId)?.milestones ?? empty;
  }

  function restoreSnapshot(boardId, milestones) {
    if (!db.isTransaction) throw new Error('La restauration des jalons exige une transaction SQLite.');
    if (milestones !== empty) seed.run(boardId, milestones);
  }

  return {
    read(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        const current = select.get(boardId);
        return { version: current?.version ?? 0, milestones: JSON.parse(current?.milestones ?? empty) };
      }, 'DEFERRED');
    },
    update(boardId, userId, { expectedVersion, draftScope, milestones }, principal) {
      return transaction(() => {
        requireWriteBoard(boardId, userId, draftScope, principal);
        const current = select.get(boardId);
        const version = current?.version ?? 0;
        const encoded = JSON.stringify(milestones);
        if (encoded === (current?.milestones ?? empty)) return { state: { version, milestones }, changed: false };
        if (expectedVersion !== version) {
          throw new RequestError(409, 'timeline_milestones_changed', 'Les jalons ont changé. Actualisez-les avant de réessayer.');
        }
        save.run(boardId, version + 1, encoded);
        return { state: { version: version + 1, milestones }, changed: true };
      });
    },
    capture,
    restoreSnapshot,
    copying(sourceBoardId) {
      const milestones = capture(sourceBoardId);
      return targetBoardId => restoreSnapshot(targetBoardId, milestones);
    },
  };
}
