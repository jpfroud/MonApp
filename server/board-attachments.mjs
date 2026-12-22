import { createHash, randomUUID } from 'node:crypto';
import { attachmentId, invalid, RequestError } from './validation.mjs';

export { attachmentId } from './validation.mjs';

export const attachmentLimits = Object.freeze({
  fileBytes: 8 * 1024 * 1024, boardBytes: 40 * 1024 * 1024, serviceBytes: 512 * 1024 * 1024,
  boardFiles: 50, boardReceipts: 2000, serviceReceipts: 100_000, undoMs: 15 * 60 * 1000,
});

export const boardAttachmentsSchema = `
  CREATE TABLE IF NOT EXISTS board_attachment_blobs (
    id TEXT PRIMARY KEY,
    byte_length INTEGER NOT NULL CHECK (byte_length BETWEEN 1 AND ${attachmentLimits.fileBytes}),
    bytes BLOB NOT NULL CHECK (length(bytes) = byte_length)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_attachment_blobs_sizes ON board_attachment_blobs(byte_length);
  CREATE TABLE IF NOT EXISTS board_attachments (
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    id TEXT NOT NULL CHECK (length(id) = 36),
    uploader_id TEXT NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    media_type TEXT NOT NULL,
    byte_length INTEGER NOT NULL CHECK (byte_length BETWEEN 1 AND ${attachmentLimits.fileBytes}),
    digest TEXT NOT NULL CHECK (length(digest) = 64),
    blob_id TEXT REFERENCES board_attachment_blobs(id),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at INTEGER NOT NULL,
    deleted_at INTEGER,
    undo_until INTEGER,
    PRIMARY KEY (board_id, id),
    CHECK ((deleted_at IS NULL) = (undo_until IS NULL)),
    CHECK (deleted_at IS NOT NULL OR blob_id IS NOT NULL),
    CHECK (undo_until IS NULL OR undo_until >= deleted_at)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_attachments_by_blob ON board_attachments(blob_id) WHERE blob_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS board_attachments_expiry ON board_attachments(undo_until) WHERE blob_id IS NOT NULL AND deleted_at IS NOT NULL;
  CREATE TRIGGER IF NOT EXISTS board_attachments_free_deleted_blob AFTER DELETE ON board_attachments
  WHEN OLD.blob_id IS NOT NULL BEGIN
    DELETE FROM board_attachment_blobs WHERE id = OLD.blob_id
      AND NOT EXISTS (SELECT 1 FROM board_attachments WHERE blob_id = OLD.blob_id);
  END;
  CREATE TRIGGER IF NOT EXISTS board_attachments_free_removed_blob AFTER UPDATE OF blob_id ON board_attachments
  WHEN OLD.blob_id IS NOT NULL AND NEW.blob_id IS NOT OLD.blob_id BEGIN
    DELETE FROM board_attachment_blobs WHERE id = OLD.blob_id
      AND NOT EXISTS (SELECT 1 FROM board_attachments WHERE blob_id = OLD.blob_id);
  END;
`;

const types = new Map([
  ['pdf', 'application/pdf'], ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'], ['txt', 'text/plain'], ['csv', 'text/csv'], ['webm', 'video/webm'], ['mp4', 'video/mp4'],
]);
const invalidName = () => invalid('Le nom du fichier est invalide.');
const unsupportedType = () => new RequestError(415, 'unsupported_attachment_type', 'Choisissez un PDF, une image PNG, JPEG ou WebP, un texte TXT ou CSV, ou une vidéo WebM ou MP4.');
const missing = () => new RequestError(404, 'attachment_not_found', 'Fichier introuvable.');
const conflict = (code, message) => new RequestError(409, code, message);
const quotaExceeded = () => conflict('attachment_quota', 'La limite de stockage des fichiers a été atteinte.');
const expired = () => conflict('attachment_expired', 'Le délai de rétablissement de ce fichier est dépassé.');
const pdfSignature = Buffer.from('%PDF-');
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpegSignature = Buffer.from([0xff, 0xd8, 0xff]);
const webpRiffSignature = Buffer.from('RIFF');
const webpFormat = Buffer.from('WEBP');
const webmSignature = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
const mp4Brands = new Set(['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'iso7', 'iso8', 'iso9', 'mp41', 'mp42', 'avc1', 'dash', 'M4V ', 'msdh', 'cmfc', 'cmfs']);
const utf8 = new TextDecoder('utf-8', { fatal: true });

const mediaType = name => types.get(name.slice(name.lastIndexOf('.') + 1).toLowerCase());
const videoType = (type) => type === 'video/webm' || type === 'video/mp4';

export function attachmentName(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/u.test(value)) {
    throw invalidName();
  }
  const name = value.trim().normalize('NFC');
  const leading = name.split('.')[0].trimEnd();
  if (!leading || name.length > 160 || Buffer.byteLength(name) > 255
    || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])$/iu.test(leading)) throw invalidName();
  if (!name.includes('.') || !mediaType(name)) throw unsupportedType();
  return name;
}

export function attachmentVersion(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw invalid('Version de fichier invalide.');
  return value;
}

function ebmlInteger(data, offset, end, keepMarker = false) {
  const first = data[offset];
  let marker = 0x80;
  let width = 1;
  while (marker && (first & marker) === 0) { marker >>>= 1; width += 1; }
  if (!marker || width > 4 || offset + width > end) return undefined;
  let value = keepMarker ? first : first & (marker - 1);
  for (let index = 1; index < width; index += 1) value = value * 256 + data[offset + index];
  if (!keepMarker && value === 2 ** (7 * width) - 1) return undefined;
  return { value, end: offset + width };
}

function isWebm(data) {
  if (!data.subarray(0, 4).equals(webmSignature)) return false;
  const header = ebmlInteger(data, 4, data.length);
  if (!header || header.value > 4096 || header.end + header.value > data.length) return false;
  const end = header.end + header.value;
  let offset = header.end;
  while (offset < end) {
    const id = ebmlInteger(data, offset, end, true);
    const size = id && ebmlInteger(data, id.end, end);
    if (!size || size.end + size.value > end) return false;
    if (id.value === 0x4282) return size.value === 4 && data.toString('latin1', size.end, size.end + 4) === 'webm';
    offset = size.end + size.value;
  }
  return false;
}

function isMp4(data) {
  if (data.length < 16 || data.toString('latin1', 4, 8) !== 'ftyp') return false;
  const end = data.readUInt32BE(0);
  if (end < 16 || end > data.length || end > 4096 || end % 4 !== 0) return false;
  if (mp4Brands.has(data.toString('latin1', 8, 12))) return true;
  for (let offset = 16; offset < end; offset += 4) if (mp4Brands.has(data.toString('latin1', offset, offset + 4))) return true;
  return false;
}

function validateBytes(bytes, type) {
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength) throw invalid('Le fichier est vide ou invalide.');
  if (bytes.byteLength > attachmentLimits.fileBytes) {
    throw new RequestError(413, 'attachment_too_large', 'Un fichier peut contenir au plus 8 Mio.');
  }
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const startsWith = signature => data.subarray(0, signature.length).equals(signature);
  let valid;
  switch (type) {
    case 'application/pdf': valid = startsWith(pdfSignature); break;
    case 'image/png': valid = startsWith(pngSignature); break;
    case 'image/jpeg': valid = startsWith(jpegSignature); break;
    case 'image/webp': valid = startsWith(webpRiffSignature) && data.subarray(8, 12).equals(webpFormat); break;
    case 'video/webm': valid = isWebm(data); break;
    case 'video/mp4': valid = isMp4(data); break;
    default:
      try { valid = !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(utf8.decode(data)); }
      catch { valid = false; }
  }
  if (!valid) throw unsupportedType();
  return data;
}

const isoDate = value => value === null ? null : new Date(value).toISOString();
const summary = row => ({
  id: row.id, name: row.name, byteLength: row.byte_length, mediaType: row.media_type,
  version: row.version, createdAt: isoDate(row.created_at), deletedAt: isoDate(row.deleted_at), undoUntil: isoDate(row.undo_until),
});

export function createBoardAttachments(db, { requireBoard, requireWriteBoard, requireReplication = () => {}, transaction, now = Date.now,
  boardUnderRetentionHold = () => '0', requireUpload = () => {},
}) {
  const columns = 'id, uploader_id, name, media_type, byte_length, digest, blob_id, version, created_at, deleted_at, undo_until';
  const statement = Object.fromEntries(Object.entries({
    byId: `SELECT ${columns} FROM board_attachments WHERE board_id = ? AND id = ?`,
    active: `SELECT ${columns} FROM board_attachments WHERE board_id = ? AND deleted_at IS NULL ORDER BY created_at DESC, id`,
    deleted: `SELECT ${columns} FROM board_attachments WHERE board_id = ? AND deleted_at IS NOT NULL AND undo_until > ? AND blob_id IS NOT NULL
      ORDER BY deleted_at DESC, id`,
    blob: 'SELECT bytes FROM board_attachment_blobs WHERE id = ?',
    insertBlob: 'INSERT INTO board_attachment_blobs (id, byte_length, bytes) VALUES (?, ?, ?)',
    insertFile: `INSERT INTO board_attachments (board_id, id, uploader_id, name, media_type, byte_length, digest, blob_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    remove: 'UPDATE board_attachments SET deleted_at = ?, undo_until = ?, version = version + 1 WHERE board_id = ? AND id = ?',
    restore: 'UPDATE board_attachments SET deleted_at = NULL, undo_until = NULL, version = version + 1 WHERE board_id = ? AND id = ?',
    boardUsage: `SELECT count(*) AS files, coalesce(sum(byte_length), 0) AS bytes FROM board_attachments
      WHERE board_id = ? AND blob_id IS NOT NULL AND (deleted_at IS NULL OR undo_until > ? OR ${boardUnderRetentionHold('board_attachments.board_id')})`,
    receiptBoard: 'SELECT count(*) AS count FROM board_attachments WHERE board_id = ?',
    receiptService: 'SELECT count(*) AS count FROM board_attachments',
    byteService: 'SELECT coalesce(sum(byte_length), 0) AS bytes FROM board_attachment_blobs',
    purgeBoardRemoved: `UPDATE board_attachments SET blob_id = NULL
      WHERE board_id = ? AND deleted_at IS NOT NULL AND blob_id IS NOT NULL AND undo_until <= ?
      AND NOT ${boardUnderRetentionHold('board_attachments.board_id')}`,
    expired: `SELECT board_id, id FROM board_attachments WHERE deleted_at IS NOT NULL AND blob_id IS NOT NULL AND undo_until <= ?
      AND NOT ${boardUnderRetentionHold('board_attachments.board_id')} ORDER BY undo_until, board_id, id LIMIT ?`,
    expireBlob: 'UPDATE board_attachments SET blob_id = NULL WHERE board_id = ? AND id = ?',
    expiredArchive: `SELECT f.board_id, f.id FROM board_attachments f JOIN board_archive_dates a ON a.board_id = f.board_id
      JOIN boards b ON b.id = f.board_id AND b.archived = 1 WHERE a.archived_at <= ?
      AND NOT ${boardUnderRetentionHold('f.board_id')} ORDER BY a.archived_at, f.board_id, f.id LIMIT ?`,
    purgeFile: 'DELETE FROM board_attachments WHERE board_id = ? AND id = ?',
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  const row = (boardId, id) => statement.byId.get(boardId, id);
  const quota = (boardId, time) => ({ ...statement.boardUsage.get(boardId, time),
    maxFiles: attachmentLimits.boardFiles, maxBytes: attachmentLimits.boardBytes, maxFileBytes: attachmentLimits.fileBytes });

  function checkCapacity(boardId, extraFiles, extraBytes, time) {
    const usage = quota(boardId, time);
    if (usage.files + extraFiles > usage.maxFiles || usage.bytes + extraBytes > usage.maxBytes
      || statement.receiptBoard.get(boardId).count + extraFiles > attachmentLimits.boardReceipts
      || statement.receiptService.get().count + extraFiles > attachmentLimits.serviceReceipts) throw quotaExceeded();
  }

  function change(boardId, userId, scope, inputId, inputVersion, restoring, principal) {
    const id = attachmentId(inputId);
    const expectedVersion = attachmentVersion(inputVersion);
    return transaction(() => {
      requireWriteBoard(boardId, userId, scope, principal);
      const file = row(boardId, id);
      if (!file) throw missing();
      const time = now();
      const removed = file.deleted_at !== null;
      if (restoring && removed && (!file.blob_id || file.undo_until <= time)) throw expired();
      const alreadyApplied = restoring !== removed;
      if (alreadyApplied && (file.version === expectedVersion || file.version === expectedVersion + 1)) {
        return { file: summary(file), changed: false };
      }
      if (file.version !== expectedVersion) throw conflict('attachment_changed', 'Ce fichier a changé. Actualisez la liste.');
      if (restoring) statement.restore.run(boardId, id);
      else statement.remove.run(time, time + attachmentLimits.undoMs, boardId, id);
      return { file: summary(row(boardId, id)), changed: true };
    });
  }

  function readActiveFile(boardId, id, headOnly) {
    const file = row(boardId, id);
    if (!file || file.deleted_at !== null || file.blob_id === null) throw missing();
    return { file: summary(file), bytes: headOnly ? null : statement.blob.get(file.blob_id).bytes };
  }

  return {
    isActiveVideo(boardId, id) {
      const file = row(boardId, id);
      return file?.deleted_at === null && file.blob_id !== null && videoType(file.media_type);
    },
    requireVideo(boardId, id, expectedVersion) {
      const file = row(boardId, id);
      if (!file || file.deleted_at !== null || file.blob_id === null) throw missing();
      if (expectedVersion !== undefined && file.version !== expectedVersion) {
        throw conflict('attachment_changed', 'Le fichier a changé. Ouvrez de nouveau la vidéo.');
      }
      if (!videoType(file.media_type)) {
        throw new RequestError(415, 'transcription_media_type', 'Choisissez une vidéo WebM ou MP4.');
      }
    },
    requirePdf(boardId, id, expectedVersion) {
      const { file } = readActiveFile(boardId, attachmentId(id), true);
      if (file.version !== attachmentVersion(expectedVersion)) throw conflict('attachment_changed', 'Ce fichier a changé. Actualisez la liste.');
      if (file.mediaType !== 'application/pdf') throw new RequestError(415, 'attachment_pages_media_type', 'Choisissez un fichier PDF.');
    },
    list(boardId, userId, principal) {
      return transaction(() => {
        const { role } = requireBoard(boardId, userId, undefined, principal);
        const time = now();
        const deleted = role === 'owner' || role === 'editor' ? statement.deleted.all(boardId, time).map(summary) : [];
        return { files: statement.active.all(boardId).map(summary), deleted, quota: quota(boardId, time) };
      }, 'DEFERRED');
    },
    put(boardId, userId, scope, { id: inputId, name: inputName, bytes }, principal) {
      const id = attachmentId(inputId);
      const name = attachmentName(inputName);
      const type = mediaType(name);
      const data = validateBytes(bytes, type);
      const digest = createHash('sha256').update(data).digest('hex');
      return transaction(() => {
        requireWriteBoard(boardId, userId, scope, principal);
        const prior = row(boardId, id);
        if (prior) {
          if (prior.uploader_id !== userId || prior.name !== name || prior.digest !== digest) {
            throw conflict('attachment_conflict', 'Cet identifiant désigne un autre fichier.');
          }
          if (prior.deleted_at !== null) throw conflict('attachment_removed', 'Ce fichier a été retiré.');
          return { file: summary(prior), changed: false };
        }
        requireUpload(boardId, userId);
        const time = now();
        statement.purgeBoardRemoved.run(boardId, time);
        checkCapacity(boardId, 1, data.length, time);
        if (statement.byteService.get().bytes + data.length > attachmentLimits.serviceBytes) throw quotaExceeded();
        const blobId = randomUUID();
        statement.insertBlob.run(blobId, data.length, data);
        statement.insertFile.run(boardId, id, userId, name, type, data.length, digest, blobId, time);
        return { file: summary(row(boardId, id)), changed: true };
      });
    },
    download(boardId, userId, inputId, headOnly = false, principal) {
      const id = attachmentId(inputId);
      return transaction(() => {
        requireReplication(requireBoard(boardId, userId, undefined, principal));
        return readActiveFile(boardId, id, headOnly);
      }, 'DEFERRED');
    },
    transcriptionSource(boardId, userId, scope, inputId, headOnly = false, principal) {
      const id = attachmentId(inputId);
      return transaction(() => {
        requireReplication(requireWriteBoard(boardId, userId, scope, principal));
        return readActiveFile(boardId, id, headOnly);
      }, 'DEFERRED');
    },
    remove(boardId, userId, scope, id, expectedVersion, principal) {
      return change(boardId, userId, scope, id, expectedVersion, false, principal);
    },
    restore(boardId, userId, scope, id, expectedVersion, principal) {
      return change(boardId, userId, scope, id, expectedVersion, true, principal);
    },
    copyActive(sourceId, targetId, ownerId, copiedIds) {
      if (!db.isTransaction) throw new Error('Attachment copy requires a transaction');
      const rows = statement.active.all(sourceId);
      if (!rows.length) return 0;
      const time = now();
      checkCapacity(targetId, rows.length, rows.reduce((bytes, file) => bytes + file.byte_length, 0), time);
      for (const file of rows) {
        const id = randomUUID();
        statement.insertFile.run(targetId, id, ownerId, file.name, file.media_type, file.byte_length, file.digest, file.blob_id, time);
        copiedIds?.set(file.id, id);
      }
      return rows.length;
    },
    pruneExpired({ limit = 20, archivedBefore } = {}) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100
        || (archivedBefore !== undefined && !Number.isSafeInteger(archivedBefore))) throw new RangeError('Invalid attachment cleanup limit or cutoff');
      return transaction(() => {
        const archived = archivedBefore === undefined ? [] : statement.expiredArchive.all(archivedBefore, limit);
        for (const file of archived) statement.purgeFile.run(file.board_id, file.id);
        const elapsed = archived.length < limit ? statement.expired.all(now(), limit - archived.length) : [];
        for (const file of elapsed) statement.expireBlob.run(file.board_id, file.id);
        return archived.length + elapsed.length;
      });
    },
  };
}
