import { randomUUID } from 'node:crypto';
import { boardUnderRetentionHold } from './board-retention.mjs';
import { audioLimitMs } from './attachment-transcription.mjs';
import { invalid, requireRecord, RequestError } from './validation.mjs';

const cueLimit = 512;
const textLimit = 50_000;
const storageLimit = 192 * 1024;
export const transcriptBodyLimit = 352 * 1024;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu;
const unsupportedText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;

export const attachmentTranscriptSchema = `
  CREATE TABLE IF NOT EXISTS board_attachment_transcripts (
    board_id TEXT NOT NULL,
    attachment_id TEXT NOT NULL,
    version TEXT NOT NULL CHECK (length(version) = 36),
    previous_version TEXT CHECK (previous_version IS NULL OR length(previous_version) = 36),
    writer_id TEXT NOT NULL,
    cues TEXT CHECK (cues IS NULL OR (length(CAST(cues AS BLOB)) <= ${storageLimit} AND json_valid(cues))),
    PRIMARY KEY (board_id, attachment_id),
    FOREIGN KEY (board_id, attachment_id) REFERENCES board_attachments(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS board_attachment_transcripts_purge AFTER UPDATE OF blob_id ON board_attachments
  WHEN OLD.blob_id IS NOT NULL AND NEW.blob_id IS NULL BEGIN
    DELETE FROM board_attachment_transcripts WHERE board_id = NEW.board_id AND attachment_id = NEW.id;
  END;
`;

function transcriptVersion(value) {
  if (typeof value !== 'string' || !uuid.test(value)) throw invalid('Version de sous-titres invalide.');
  return value.toLowerCase();
}

export function attachmentTranscriptInput(input) {
  const { expectedVersion, cues } = requireRecord(input);
  if (Object.keys(input).length !== 2 || !Array.isArray(cues) || cues.length < 1 || cues.length > cueLimit) {
    throw invalid('Indiquez entre 1 et 512 segments de sous-titres.');
  }
  const version = expectedVersion === null ? null : transcriptVersion(expectedVersion);
  let previousStart = 0;
  let chars = 0;
  const normalized = cues.map(cue => {
    const { startMs, endMs, text } = requireRecord(cue);
    if (Object.keys(cue).length !== 3 || !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs)
      || startMs < previousStart || endMs <= startMs || endMs > audioLimitMs) {
      throw invalid('Les segments doivent suivre leur ordre de lecture et se terminer avant trois minutes.');
    }
    if (typeof text !== 'string' || !text.isWellFormed() || !text.trim() || unsupportedText.test(text)) {
      throw invalid('Le texte d’un segment est vide ou invalide.');
    }
    chars += text.length;
    if (chars >= textLimit) throw invalid('Les sous-titres doivent contenir moins de 50 000 caractères.');
    previousStart = startMs;
    return { startMs, endMs, text };
  });
  return { expectedVersion: version, cues: normalized };
}

export function attachmentTranscriptRemoval(input) {
  const { expectedVersion } = requireRecord(input);
  if (Object.keys(input).length !== 1) throw invalid('Indiquez la version de sous-titres à retirer.');
  return transcriptVersion(expectedVersion);
}

function changed() {
  return new RequestError(409, 'transcript_changed', 'Les sous-titres ont changé. Relisez la dernière version avant de réessayer.');
}

function project(row) {
  return row?.cues != null ? { version: row.version, language: 'fr', cues: JSON.parse(row.cues) } : null;
}

export function createAttachmentTranscripts(db, { requireBoard, requireWriteBoard, requireReplication, requireVideo, requireOpenWriting, transaction }) {
  const get = db.prepare(`SELECT version, previous_version, writer_id, cues
    FROM board_attachment_transcripts WHERE board_id = ? AND attachment_id = ?`);
  const held = db.prepare(`SELECT ${boardUnderRetentionHold('?')} AS held`);
  /** Un tableau gelé garde ce qui a été transcrit : ni retrait, ni remplacement. Ajouter une première transcription reste possible. */
  function requireUnheld(boardId) {
    if (held.get(boardId).held) throw new RequestError(409, 'board_retention_hold', 'Ce tableau est gelé par son organisation : ses sous-titres ne peuvent être ni modifiés ni retirés.');
  }
  const write = db.prepare(`INSERT INTO board_attachment_transcripts (board_id, attachment_id, version, previous_version, writer_id, cues)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (board_id, attachment_id) DO UPDATE SET version = excluded.version,
      previous_version = excluded.previous_version, writer_id = excluded.writer_id, cues = excluded.cues`);
  const retire = db.prepare(`UPDATE board_attachment_transcripts SET cues = NULL, previous_version = NULL, writer_id = ?
    WHERE board_id = ? AND attachment_id = ?`);
  return {
    read(boardId, userId, id, principal) {
      return transaction(() => {
        requireReplication(requireBoard(boardId, userId, undefined, principal));
        requireVideo(boardId, userId, id);
        return { transcript: project(get.get(boardId, id)) };
      }, 'DEFERRED');
    },
    set(boardId, userId, scope, id, fileVersion, { expectedVersion, cues }, principal) {
      const payload = JSON.stringify(cues);
      return transaction(() => {
        requireReplication(requireWriteBoard(boardId, userId, scope, principal));
        requireVideo(boardId, userId, id, fileVersion);
        const current = get.get(boardId, id);
        const previous = current?.cues != null ? current.version : null;
        if (previous !== expectedVersion) {
          if (current?.cues === payload && current.previous_version === expectedVersion && current.writer_id === userId) {
            return { transcript: project(current), changed: false };
          }
          throw changed();
        }
        if (current?.cues === payload) return { transcript: project(current), changed: false };
        requireOpenWriting(boardId);
        if (previous !== null) requireUnheld(boardId);
        const version = randomUUID();
        write.run(boardId, id, version, expectedVersion, userId, payload);
        return { transcript: { version, language: 'fr', cues }, changed: true };
      });
    },
    remove(boardId, userId, scope, id, fileVersion, expectedVersion, principal) {
      return transaction(() => {
        requireReplication(requireWriteBoard(boardId, userId, scope, principal));
        requireVideo(boardId, userId, id, fileVersion);
        const current = get.get(boardId, id);
        if (!current || current.version !== expectedVersion) throw changed();
        if (current.cues === null) {
          if (current.writer_id !== userId) throw changed();
          return { transcript: null, changed: false };
        }
        requireUnheld(boardId);
        retire.run(userId, boardId, id);
        return { transcript: null, changed: true };
      });
    },
    copyActive(sourceId, targetId, ownerId, attachmentIds) {
      if (!db.isTransaction) throw new Error('Attachment transcript copy requires a transaction');
      for (const [source, target] of attachmentIds) {
        const current = get.get(sourceId, source);
        if (current?.cues != null) write.run(targetId, target, randomUUID(), null, ownerId, current.cues);
      }
    },
  };
}
