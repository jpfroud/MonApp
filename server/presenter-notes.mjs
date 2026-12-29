import { randomUUID } from 'node:crypto';
import { invalid, RequestError, requireRecord } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const presenterNoteTextLimit = 2000;
const memberSlotLimit = 256;
const installationSlotLimit = 16_384;
const cutExpiryBatch = 64;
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
  CREATE TABLE IF NOT EXISTS board_presenter_note_cuts (
    board_id TEXT NOT NULL,
    frame_id TEXT NOT NULL,
    delete_revision INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    version TEXT NOT NULL CHECK (length(version) = 36),
    text TEXT CHECK (text IS NULL OR length(CAST(text AS BLOB)) <= ${presenterNoteTextLimit * 3}),
    PRIMARY KEY (board_id, frame_id, delete_revision, user_id),
    FOREIGN KEY (board_id, user_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE,
    FOREIGN KEY (board_id, frame_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_presenter_note_cuts_expiry ON board_presenter_note_cuts(expires_at);
  CREATE INDEX IF NOT EXISTS board_presenter_note_cuts_member ON board_presenter_note_cuts(board_id, user_id, expires_at);
  CREATE TRIGGER IF NOT EXISTS board_presenter_note_cuts_discard_archived_board
  AFTER UPDATE OF archived ON boards WHEN NEW.archived <> 0 AND OLD.archived = 0
  BEGIN
    DELETE FROM board_presenter_note_cuts WHERE board_id = OLD.id;
  END;
`;

export function presenterNoteInput(value) {
  const input = requireRecord(value);
  const { text, expectedVersion, frameRevision } = input;
  if (Object.keys(input).some(key => !['text', 'expectedVersion', 'frameRevision'].includes(key))) {
    throw invalid('Paramètres de note de présentation invalides.');
  }
  if (text !== null && (typeof text !== 'string' || text.length > presenterNoteTextLimit || !text.isWellFormed() || controls.test(text))) {
    throw invalid(phrase('La note de présentation accepte jusqu’à {max} caractères.', { max: presenterNoteTextLimit }));
  }
  if ((expectedVersion !== null && (typeof expectedVersion !== 'string' || !versionFormat.test(expectedVersion)))
    || !Number.isSafeInteger(frameRevision)) {
    throw invalid('Version de note ou de zone invalide.');
  }
  return { text, expectedVersion, frameRevision };
}

export function createPresenterNotes(db, { requireBoard, transaction, now = Date.now }) {
  const frame = db.prepare(`SELECT created_revision FROM board_objects
    WHERE board_id = ? AND id = ? AND deleted = 0 AND json_extract(payload, '$.type') = 'frame'`);
  const read = db.prepare('SELECT text, version FROM board_presenter_notes WHERE board_id = ? AND user_id = ? AND frame_id = ?');
  // La borne de toute l’installation se lit sans attendre les autres tableaux : des notes écrites au même instant la dépassent de quelques-unes.
  const slots = db.prepare(`SELECT /* board :boardId */
    (SELECT COUNT(*) FROM board_presenter_notes WHERE board_id = :boardId AND user_id = :userId) +
    (SELECT COUNT(*) FROM board_presenter_note_cuts WHERE board_id = :boardId AND user_id = :userId AND expires_at > :cutoff) AS member_slots,
    (SELECT COUNT(*) FROM board_presenter_notes) +
    (SELECT COUNT(*) FROM board_presenter_note_cuts WHERE expires_at > :cutoff) AS installation_slots`);
  const save = db.prepare(`INSERT INTO board_presenter_notes (board_id, user_id, frame_id, version, text) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(board_id, user_id, frame_id) DO UPDATE SET version = excluded.version, text = excluded.text`);
  const captureCut = db.prepare(`INSERT /* board :boardId */ INTO board_presenter_note_cuts
    (board_id, frame_id, delete_revision, user_id, expires_at, version, text)
    SELECT board_id, frame_id, :deleteRevision, user_id, :expiresAt, version, text
    FROM board_presenter_notes WHERE board_id = :boardId AND frame_id = :frameId AND (text IS NOT NULL OR :emptied = 1) ON CONFLICT DO NOTHING`);
  const restoreCut = db.prepare(`INSERT /* board :boardId */ INTO board_presenter_notes (board_id, user_id, frame_id, version, text)
    SELECT board_id, user_id, frame_id, version, text FROM board_presenter_note_cuts
    WHERE board_id = :boardId AND frame_id = :frameId AND delete_revision = :deleteRevision AND expires_at > :cutoff`);
  const removeCut = db.prepare(`DELETE FROM board_presenter_note_cuts
    WHERE board_id = ? AND frame_id = ? AND delete_revision = ?`);
  const hasExpiredCut = db.prepare('SELECT 1 FROM board_presenter_note_cuts WHERE expires_at <= ? LIMIT 1');
  const pruneCuts = db.prepare(`DELETE FROM board_presenter_note_cuts
    WHERE (board_id, frame_id, delete_revision, user_id) IN (
      SELECT board_id, frame_id, delete_revision, user_id FROM board_presenter_note_cuts WHERE expires_at <= ?
      ORDER BY expires_at, board_id, frame_id, delete_revision, user_id LIMIT ?
    )`);

  function currentNote(boardId, userId, frameId, principal) {
    requireBoard(boardId, userId, undefined, principal);
    const currentFrame = frame.get(boardId, frameId);
    if (!currentFrame) throw new RequestError(404, 'presenter_frame_not_found', 'Zone de présentation introuvable.');
    const current = read.get(boardId, userId, frameId);
    return { text: current?.text ?? null, version: current?.version ?? null, frameRevision: currentFrame.created_revision };
  }

  return {
    read: (boardId, userId, frameId, principal) => transaction(() => currentNote(boardId, userId, frameId, principal), 'DEFERRED'),
    set(boardId, userId, frameId, { text, expectedVersion, frameRevision }, principal) {
      return transaction(() => {
        const current = currentNote(boardId, userId, frameId, principal);
        if (current.frameRevision !== frameRevision) {
          throw new RequestError(409, 'presenter_frame_changed', 'Cette zone a été recréée. Rouvrez sa note avant de l’enregistrer.');
        }
        if (current.version !== expectedVersion) {
          throw new RequestError(409, 'presenter_note_changed', 'Cette note a changé dans un autre onglet. Relisez la version enregistrée.');
        }
        if (current.text === text) return current;
        if (current.version === null) {
          const { member_slots, installation_slots } = slots.get({ boardId, userId, cutoff: now() });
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
    /** `emptied` : garde aussi la trace des notes vidées, comme la coupe d’une grille l’a toujours fait. */
    captureCut(boardId, frameId, deleteRevision, expiresAt, emptied = true) {
      if (!db.isTransaction) throw new Error('Presenter note capture requires a transaction.');
      captureCut.run({ boardId, frameId, deleteRevision, expiresAt, emptied: Number(emptied) });
    },
    restoreCut(boardId, frameId, deleteRevision, cutoff) {
      if (!db.isTransaction) throw new Error('Presenter note recovery requires a transaction.');
      restoreCut.run({ boardId, frameId, deleteRevision, cutoff });
      removeCut.run(boardId, frameId, deleteRevision);
    },
    pruneCuts() {
      const cutoff = now();
      if (hasExpiredCut.get(cutoff)) transaction(() => pruneCuts.run(cutoff, cutExpiryBatch));
    },
  };
}
