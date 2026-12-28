import { randomUUID } from 'node:crypto';
import { boardObjectInput, identifier, invalid, RequestError, requireRecord } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const frameStageNoteLimit = 16;
export const frameStageTextLimit = 2000;
export const frameStageBodyLimit = 128 * 1024;
const maxStageBytes = 112 * 1024;
const boardActiveLimit = 8;
const installationActiveLimit = 512;
const boardSlotLimit = 128;
const installationSlotLimit = 8192;
const boardReceiptLimit = 128;
const installationReceiptLimit = 8192;
const coordinateLimit = 1e8;
const minNoteSide = 36;
const unsafeTextControls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e]/u;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export const frameStageSchema = `
  CREATE TABLE IF NOT EXISTS board_frame_stages (
    board_id TEXT NOT NULL,
    frame_id TEXT NOT NULL,
    frame_revision INTEGER NOT NULL,
    version TEXT NOT NULL CHECK (length(version) = 36),
    notes TEXT NOT NULL CHECK (length(CAST(notes AS BLOB)) <= ${maxStageBytes}),
    note_count INTEGER NOT NULL CHECK (note_count BETWEEN 0 AND ${frameStageNoteLimit}),
    PRIMARY KEY (board_id, frame_id),
    FOREIGN KEY (board_id, frame_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE,
    CHECK (json_valid(notes) AND json_type(notes) = 'array' AND json_array_length(notes) = note_count)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_frame_stages_active ON board_frame_stages(board_id, frame_id) WHERE note_count > 0;
  CREATE TRIGGER IF NOT EXISTS board_frame_stages_protect_frame
  BEFORE UPDATE OF deleted ON board_objects WHEN OLD.deleted = 0 AND NEW.deleted = 1
  BEGIN
    SELECT RAISE(ABORT, 'Reveal or clear the prepared frame before deletion')
      WHERE EXISTS (SELECT 1 FROM board_frame_stages WHERE board_id = OLD.board_id AND frame_id = OLD.id AND note_count > 0);
    DELETE FROM board_frame_stages WHERE board_id = OLD.board_id AND frame_id = OLD.id AND note_count = 0;
  END;
  CREATE TABLE IF NOT EXISTS board_frame_stage_reveals (
    ordinal INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    operation_id TEXT NOT NULL CHECK (length(operation_id) = 36),
    frame_id TEXT NOT NULL,
    frame_revision INTEGER NOT NULL,
    stage_version TEXT NOT NULL CHECK (length(stage_version) = 36),
    first_revision INTEGER NOT NULL CHECK (first_revision > 0),
    last_revision INTEGER NOT NULL,
    published_count INTEGER NOT NULL CHECK (published_count BETWEEN 1 AND ${frameStageNoteLimit}),
    UNIQUE (board_id, user_id, operation_id),
    CHECK (last_revision = first_revision + published_count - 1)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS board_frame_stage_reveals_recent ON board_frame_stage_reveals(board_id, ordinal);
`;

function uuidInput(value, errorMessage) {
  if (typeof value !== 'string' || !uuid.test(value)) throw invalid(errorMessage);
  return value.toLowerCase();
}

function stageGuard(input) {
  if (!Number.isSafeInteger(input.frameRevision)) throw invalid('Version de la zone invalide.');
  return {
    frameRevision: input.frameRevision,
    draftScope: identifier(input.draftScope),
    expectedVersion: input.expectedVersion === null ? null : uuidInput(input.expectedVersion, 'Version de la préparation invalide.'),
  };
}

function noteInput(value) {
  const message = phrase('Chaque post-it accepte de 1 à {max} caractères de texte.', { max: frameStageTextLimit });
  if (typeof value !== 'string' || !value.isWellFormed() || unsafeTextControls.test(value)) throw invalid(message);
  const text = value.replace(/\r\n?/gu, '\n').trim();
  if (!text || text.length > frameStageTextLimit) throw invalid(message);
  return text;
}

export function frameStageSaveInput(value) {
  const input = requireRecord(value);
  if (Object.keys(input).length !== 4 || !Array.isArray(input.notes) || input.notes.length > frameStageNoteLimit) {
    throw invalid(phrase('Une préparation accepte jusqu’à {max} post-it.', { max: frameStageNoteLimit }));
  }
  return { ...stageGuard(input), notes: input.notes.map(noteInput) };
}

export function frameStageRevealInput(value) {
  const input = requireRecord(value);
  if (Object.keys(input).length !== 4 || input.expectedVersion === null) throw invalid('Indiquez la version à révéler.');
  return { ...stageGuard(input), operationId: uuidInput(input.operationId, 'Identifiant de révélation invalide.') };
}

export function frameStageLayout(frame, count) {
  if (!Number.isSafeInteger(count) || count < 1 || count > frameStageNoteLimit) throw invalid('Nombre de post-it invalide.');
  const width = Math.min(frame.x + frame.w, coordinateLimit) - frame.x;
  const height = Math.min(frame.y + frame.h, coordinateLimit) - frame.y;
  const shortestSide = Math.min(width, height);
  const padding = Math.min(16, shortestSide / 10);
  const gap = Math.min(12, shortestSide / 16);
  let best;
  for (let columns = 1; columns <= Math.min(count, 4); columns++) {
    const rows = Math.ceil(count / columns);
    const w = Math.min(160, (width - 2 * padding - gap * (columns - 1)) / columns);
    const h = Math.min(160, (height - 2 * padding - gap * (rows - 1)) / rows);
    const score = Math.min(w, h);
    if (score >= minNoteSide && (!best || score > best.score)) best = { columns, rows, w, h, score };
  }
  if (!best) throw new RequestError(409, 'frame_stage_no_room', 'Agrandissez la zone pour y placer les post-it préparés.');
  const { columns, rows, w, h } = best;
  const left = frame.x + (width - columns * w - (columns - 1) * gap) / 2;
  const top = frame.y + (height - rows * h - (rows - 1) * gap) / 2;
  return Array.from({ length: count }, (_, index) => ({
    x: left + (index % columns) * (w + gap), y: top + Math.floor(index / columns) * (h + gap), w, h,
  }));
}

function response(frameRevision, stage) {
  return { frameRevision, stage: stage ? { version: stage.version, notes: JSON.parse(stage.notes) } : null };
}

function receiptOf({ operation_id, first_revision, last_revision, published_count }) {
  return { operationId: operation_id, firstRevision: first_revision, lastRevision: last_revision, publishedCount: published_count };
}

function stageChanged() {
  return new RequestError(409, 'frame_stage_changed', 'La préparation a changé. Relisez les post-it avant de continuer.');
}

export function createFrameStages(db, { transaction, requireBoard, requireWriteBoard, requireOrganizationSso, readBoardObject, requireOpenWriting, publish }) {
  const read = db.prepare('SELECT frame_revision, version, notes, note_count FROM board_frame_stages WHERE board_id = ? AND frame_id = ?');
  const write = db.prepare(`INSERT INTO board_frame_stages (board_id, frame_id, frame_revision, version, notes, note_count)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(board_id, frame_id) DO UPDATE SET frame_revision = excluded.frame_revision,
      version = excluded.version, notes = excluded.notes, note_count = excluded.note_count`);
  const boardUsage = db.prepare('SELECT COUNT(*) AS slots FROM board_frame_stages WHERE board_id = ?');
  // Bornes de toute l’installation, lues sans attendre les autres tableaux : deux préparations au même instant les dépassent d’une fiche.
  const storageUsage = db.prepare('SELECT /* board */ COUNT(*) AS slots FROM board_frame_stages');
  const boardActive = db.prepare('SELECT COUNT(*) AS stages FROM board_frame_stages WHERE board_id = ? AND note_count > 0');
  const storageActive = db.prepare('SELECT /* board */ COUNT(*) AS stages FROM board_frame_stages WHERE note_count > 0');
  const clearBoard = db.prepare("UPDATE board_frame_stages SET notes = '[]', note_count = 0, version = ? WHERE board_id = ? AND frame_id = ?");
  const preparedFrames = db.prepare('SELECT frame_id FROM board_frame_stages WHERE board_id = ? AND note_count > 0');
  const framePrepared = db.prepare('SELECT 1 FROM board_frame_stages WHERE board_id = ? AND frame_id = ? AND note_count > 0');
  const boardPrepared = db.prepare('SELECT 1 FROM board_frame_stages WHERE board_id = ? AND note_count > 0 LIMIT 1');
  const receipt = db.prepare(`SELECT operation_id, frame_id, frame_revision, stage_version, first_revision, last_revision, published_count
    FROM board_frame_stage_reveals WHERE board_id = ? AND user_id = ? AND operation_id = ?`);
  const saveReceipt = db.prepare(`INSERT INTO board_frame_stage_reveals
    (board_id, user_id, operation_id, frame_id, frame_revision, stage_version, first_revision, last_revision, published_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const trimBoardReceipts = db.prepare(`DELETE FROM board_frame_stage_reveals WHERE board_id = ? AND ordinal < (
    SELECT ordinal FROM board_frame_stage_reveals WHERE board_id = ? ORDER BY ordinal DESC LIMIT 1 OFFSET ${boardReceiptLimit - 1})`);
  const trimStorageReceipts = db.prepare(`DELETE FROM board_frame_stage_reveals WHERE ordinal < (
    SELECT ordinal FROM board_frame_stage_reveals ORDER BY ordinal DESC LIMIT 1 OFFSET ${installationReceiptLimit - 1})`);

  function requireStageOwner(board, userId, principal) {
    if (board.role !== 'owner' || board.owner_id !== userId) {
      throw new RequestError(403, 'forbidden', 'Seul le propriétaire peut préparer ou révéler les post-it de cette zone.');
    }
    requireOrganizationSso(board.organization_id, userId, principal);
    return board;
  }

  function target(boardId, frameId) {
    const record = readBoardObject(boardId, frameId);
    const frame = record && !record.deleted ? JSON.parse(record.payload) : null;
    if (frame?.type !== 'frame') throw new RequestError(404, 'frame_stage_frame_not_found', 'Zone introuvable.');
    return { frame, frameRevision: record.created_revision };
  }

  function requireGeneration(expectedRevision, currentRevision) {
    if (expectedRevision !== currentRevision) {
      throw new RequestError(409, 'frame_stage_frame_changed', 'Cette zone a été recréée. Rouvrez sa préparation.');
    }
  }

  function currentStage(boardId, frameId, frameRevision) {
    const stored = read.get(boardId, frameId);
    if (!stored) return null;
    requireGeneration(stored.frame_revision, frameRevision);
    return stored;
  }

  function requireQuota(boardId, stage) {
    if ((!stage && (boardUsage.get(boardId).slots >= boardSlotLimit || storageUsage.get().slots >= installationSlotLimit))
      || boardActive.get(boardId).stages >= boardActiveLimit || storageActive.get().stages >= installationActiveLimit) {
      throw new RequestError(409, 'frame_stage_limit', 'La limite de préparations privées est atteinte.');
    }
  }

  return {
    read(boardId, userId, frameId, principal) {
      return transaction(() => {
        requireStageOwner(requireBoard(boardId, userId), userId, principal);
        const { frameRevision } = target(boardId, frameId);
        return response(frameRevision, currentStage(boardId, frameId, frameRevision));
      }, 'DEFERRED');
    },
    save(boardId, userId, frameId, input, principal) {
      return transaction(() => {
        requireStageOwner(requireWriteBoard(boardId, userId, input.draftScope), userId, principal);
        const { frame, frameRevision } = target(boardId, frameId);
        requireGeneration(input.frameRevision, frameRevision);
        const stage = currentStage(boardId, frameId, frameRevision);
        if ((stage?.version ?? null) !== input.expectedVersion) throw stageChanged();
        const notes = JSON.stringify(input.notes);
        const count = input.notes.length;
        if (notes === (stage?.notes ?? '[]')) return response(frameRevision, stage);
        if (count) {
          frameStageLayout(frame, count);
          if (!stage?.note_count) requireQuota(boardId, stage);
        }
        const version = randomUUID();
        write.run(boardId, frameId, frameRevision, version, notes, count);
        return response(frameRevision, { version, notes });
      });
    },
    reveal(boardId, userId, frameId, input, principal) {
      return transaction(() => {
        const board = requireStageOwner(requireWriteBoard(boardId, userId, input.draftScope), userId, principal);
        const { frame, frameRevision } = target(boardId, frameId);
        requireGeneration(input.frameRevision, frameRevision);
        const previous = receipt.get(boardId, userId, input.operationId);
        if (previous) {
          if (previous.frame_id !== frameId || previous.frame_revision !== frameRevision || previous.stage_version !== input.expectedVersion) {
            throw new RequestError(409, 'frame_stage_operation_conflict', 'Cet identifiant correspond déjà à une autre révélation.');
          }
          return { receipt: receiptOf(previous), commits: [] };
        }
        requireOpenWriting(boardId);
        const stage = currentStage(boardId, frameId, frameRevision);
        if (stage?.version !== input.expectedVersion) throw stageChanged();
        if (!stage.note_count) throw new RequestError(409, 'frame_stage_empty', 'Ajoutez des post-it avant de révéler la zone.');
        const boxes = frameStageLayout(frame, stage.note_count);
        const objects = JSON.parse(stage.notes).map((text, index) => {
          const box = boxes[index];
          return boardObjectInput({ id: randomUUID(), type: 'sticky', text, ...box,
            color: '#fff0bc', fill: '#fff0bc', fontSize: Math.max(9, Math.min(18, Math.floor(Math.min(box.w, box.h) / 6))),
          });
        });
        // The publisher shares this SQLite transaction and leaves network delivery to its caller.
        const commits = publish(board, userId, objects);
        const firstRevision = board.revision + 1;
        const lastRevision = board.revision + objects.length;
        if (commits.length !== objects.length || commits.some(({ revision }, index) => revision !== firstRevision + index)) {
          throw new Error('Frame stage publication returned an inconsistent revision range');
        }
        saveReceipt.run(boardId, userId, input.operationId, frameId, frameRevision, stage.version, firstRevision, lastRevision, objects.length);
        write.run(boardId, frameId, frameRevision, randomUUID(), '[]', 0);
        trimBoardReceipts.run(boardId, boardId);
        trimStorageReceipts.run();
        return { receipt: { operationId: input.operationId, firstRevision, lastRevision, publishedCount: objects.length }, commits };
      });
    },
    /** Transmission après un retrait : les notes préparées en privé ne passent pas à la personne suivante. */
    clearBoard(boardId) {
      for (const { frame_id: frameId } of preparedFrames.all(boardId)) clearBoard.run(randomUUID(), boardId, frameId);
    },
    hasPreparedFrame: (boardId, frameId) => Boolean(framePrepared.get(boardId, frameId)),
    hasPreparedBoard: (boardId) => Boolean(boardPrepared.get(boardId)),
  };
}
