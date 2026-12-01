import { randomUUID } from 'node:crypto';
import { invalid, RequestError, requireRecord } from './validation.mjs';

export const presenterNoteTextLimit = 2000;
const memberSlotLimit = 256;
const installationSlotLimit = 16_384;
const versionFormat = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const controls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;

export const presenterNoteSchema = `
  CREATE TABLE IF NOT EXISTS board_presenter_notes (
    board_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    frame_id TEXT NOT NULL,
    version TEXT NOT NULL CHECK (length(version) = 36),
    text TEXT CHECK (text IS NULL OR length(CAST(text AS BLOB)) <= ${presenterNoteTextLimit * 3}),
    PRIMARY KEY (board_id, user_id, frame_id),
    FOREIGN KEY (board_id, user_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE,
    FOREIGN KEY (board_id, frame_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_presenter_notes_by_frame ON board_presenter_notes(board_id, frame_id);
  CREATE TRIGGER IF NOT EXISTS board_presenter_notes_discard_deleted_frame
  AFTER UPDATE OF deleted ON board_objects WHEN OLD.deleted = 0 AND NEW.deleted = 1
  BEGIN
    DELETE FROM board_presenter_notes WHERE board_id = OLD.board_id AND frame_id = OLD.id;
  END;
`;

export function presenterNoteInput(value) {
  const input = requireRecord(value);
  const { text, expectedVersion, frameRevision } = input;
  if (Object.keys(input).some(key => !['text', 'expectedVersion', 'frameRevision'].includes(key))) {
    throw invalid('Paramètres de note de présentation invalides.');
  }
  if (text !== null && (typeof text !== 'string' || text.length > presenterNoteTextLimit || !text.isWellFormed() || controls.test(text))) {
    throw invalid(`La note de présentation accepte jusqu’à ${presenterNoteTextLimit} caractères.`);
  }
  if ((expectedVersion !== null && (typeof expectedVersion !== 'string' || !versionFormat.test(expectedVersion)))
    || !Number.isSafeInteger(frameRevision)) {
    throw invalid('Version de note ou de cadre invalide.');
  }
  return { text, expectedVersion, frameRevision };
}

export function createPresenterNotes(db, { requireBoard, transaction }) {
  const frame = db.prepare(`SELECT created_revision FROM board_objects
    WHERE board_id = ? AND id = ? AND deleted = 0 AND json_extract(payload, '$.type') = 'frame'`);
  const read = db.prepare('SELECT text, version FROM board_presenter_notes WHERE board_id = ? AND user_id = ? AND frame_id = ?');
  const slots = db.prepare(`SELECT
    (SELECT COUNT(*) FROM board_presenter_notes WHERE board_id = ? AND user_id = ?) AS member_slots,
    (SELECT COUNT(*) FROM board_presenter_notes) AS installation_slots`);
  const save = db.prepare(`INSERT INTO board_presenter_notes (board_id, user_id, frame_id, version, text) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(board_id, user_id, frame_id) DO UPDATE SET version = excluded.version, text = excluded.text`);

  function currentNote(boardId, userId, frameId, principal) {
    requireBoard(boardId, userId, undefined, principal);
    const currentFrame = frame.get(boardId, frameId);
    if (!currentFrame) throw new RequestError(404, 'presenter_frame_not_found', 'Cadre de présentation introuvable.');
    const current = read.get(boardId, userId, frameId);
    return { text: current?.text ?? null, version: current?.version ?? null, frameRevision: currentFrame.created_revision };
  }

  return {
    read: (boardId, userId, frameId, principal) => transaction(() => currentNote(boardId, userId, frameId, principal), 'DEFERRED'),
    set(boardId, userId, frameId, { text, expectedVersion, frameRevision }, principal) {
      return transaction(() => {
        const current = currentNote(boardId, userId, frameId, principal);
        if (current.frameRevision !== frameRevision) {
          throw new RequestError(409, 'presenter_frame_changed', 'Ce cadre a été recréé. Rouvrez sa note avant de l’enregistrer.');
        }
        if (current.version !== expectedVersion) {
          throw new RequestError(409, 'presenter_note_changed', 'Cette note a changé dans un autre onglet. Relisez la version enregistrée.');
        }
        if (current.text === text) return current;
        if (current.version === null) {
          const { member_slots, installation_slots } = slots.get(boardId, userId);
          if (member_slots >= memberSlotLimit || installation_slots >= installationSlotLimit) {
            throw new RequestError(409, 'presenter_note_limit', 'La limite de notes de présentation a été atteinte.');
          }
        }
        // Clearing the text keeps a private version, protecting tabs that last saw an empty note.
        const version = randomUUID();
        save.run(boardId, userId, frameId, version, text);
        return { text, version, frameRevision };
      });
    },
  };
}
