import { createHash, randomUUID } from 'node:crypto';
import { attachmentFormat, attachmentNameLimit, refusedAttachmentName } from './attachment-kinds.mjs';
import { inspectAttachment } from './attachment-signatures.mjs';
import { blockedFile } from './organization-file-policy.mjs';
import { attachmentId, invalid, RequestError } from './validation.mjs';
import { phrase } from './phrase.mjs';
import { largestFile } from './transfer-pace.mjs';

export { attachmentId } from './validation.mjs';

const mebibyte = 1024 * 1024;
export const attachmentLimits = Object.freeze({
  fileBytes: largestFile, boardBytes: 40 * 1024 * 1024, serviceBytes: 512 * 1024 * 1024,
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

const invalidName = () => invalid('Le nom du fichier est invalide.');
const unsupportedType = message => new RequestError(415, 'unsupported_attachment_type', message);
const wrongContent = phrase('Le contenu de ce fichier ne correspond pas à son type. Il est peut-être abîmé, protégé par un mot de passe ou renommé.');
const missing = () => new RequestError(404, 'attachment_not_found', 'Fichier introuvable.');
const conflict = (code, message) => new RequestError(409, code, message);
const quotaExceeded = () => conflict('attachment_quota', 'La limite de stockage des fichiers a été atteinte.');
const serviceFull = () => conflict('attachment_service_full', phrase('Le stockage des fichiers de cette installation est plein. Prévenez la personne qui l’administre.'));
const shareFull = () => conflict('attachment_share_full', phrase('Cet espace ou ce compte a pris sa part du stockage des fichiers. Rien n’est retiré. Pour en ajouter, retirez des fichiers de ses tableaux, ou demandez à la personne qui administre Canevif d’augmenter la place.'));

/** Place des fichiers pour toute l’installation. Au-delà du quart, un espace (ou un compte, hors espace) laisse le dernier quart aux autres, s’il y en a. */
export function attachmentStorage(env = process.env) {
  const given = env.CANEVIF_FILES_MAX_MIB || String(attachmentLimits.serviceBytes / mebibyte);
  if (!/^\d{2,7}$/u.test(given) || Number(given) < 64 || Number(given) > 1024 * 1024) {
    throw new Error('CANEVIF_FILES_MAX_MIB must be a number of MiB from 64 to 1048576; 512 when not set.');
  }
  const bytes = Number(given) * mebibyte;
  return { bytes, share: bytes / 4, reserve: bytes / 4 };
}
const expired = () => conflict('attachment_expired', 'Le délai de rétablissement de ce fichier est dépassé.');
const videoType = (type) => type === 'video/webm' || type === 'video/mp4';

export function attachmentName(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/u.test(value)) {
    throw invalidName();
  }
  const name = value.trim().normalize('NFC');
  const leading = name.split('.')[0].trimEnd();
  if (!leading || name.length > attachmentNameLimit || Buffer.byteLength(name) > 255
    || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])$/iu.test(leading)) throw invalidName();
  if (!attachmentFormat(name)) throw unsupportedType(refusedAttachmentName(name));
  return name;
}

export function attachmentVersion(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw invalid('Version de fichier invalide.');
  return value;
}

function validateBytes(bytes, type) {
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength) throw invalid('Le fichier est vide ou invalide.');
  if (bytes.byteLength > attachmentLimits.fileBytes) {
    throw new RequestError(413, 'attachment_too_large', 'Un fichier peut contenir au plus 8 Mio.');
  }
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const result = inspectAttachment(data, type);
  if (result === 'macros') throw unsupportedType('Ce document contient des macros. Enregistrez une copie sans macros, puis ajoutez-la.');
  if (result !== 'valid') throw unsupportedType(wrongContent);
  return data;
}

const isoDate = value => value === null ? null : new Date(value).toISOString();
const summary = row => ({
  id: row.id, name: row.name, byteLength: row.byte_length, mediaType: row.media_type,
  version: row.version, createdAt: isoDate(row.created_at), deletedAt: isoDate(row.deleted_at), undoUntil: isoDate(row.undo_until),
});

export function createBoardAttachments(db, { requireBoard, requireWriteBoard, requireReplication = () => {}, transaction, now = Date.now,
  boardUnderRetentionHold = () => '0', requireUpload = () => {}, previews, blockedFor = () => () => false, storage = attachmentStorage(),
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
    holder: `SELECT b.owner_id, o.organization_id FROM boards b LEFT JOIN organization_boards o ON o.board_id = b.id WHERE b.id = ?`,
    // Seul espace, ou seul dont les tableaux portent des fichiers : il n’y a personne à qui garder une part.
    otherSpace: `SELECT 1 FROM organizations g WHERE g.id <> ? AND EXISTS (SELECT 1 FROM organization_boards o
      JOIN board_attachments f ON f.board_id = o.board_id WHERE o.organization_id = g.id AND f.blob_id IS NOT NULL) LIMIT 1`,
    otherAccount: 'SELECT 1 FROM users WHERE id <> ? LIMIT 1',
    // Un tableau copié partage ses fichiers avec l’original : ils ne comptent qu’une fois.
    spaceBytes: `SELECT coalesce(sum(byte_length), 0) AS bytes FROM (SELECT DISTINCT f.blob_id, f.byte_length
      FROM organization_boards o JOIN board_attachments f ON f.board_id = o.board_id WHERE o.organization_id = ? AND f.blob_id IS NOT NULL) files`,
    ownerBytes: `SELECT coalesce(sum(byte_length), 0) AS bytes FROM (SELECT DISTINCT f.blob_id, f.byte_length
      FROM boards b JOIN board_attachments f ON f.board_id = b.id WHERE b.owner_id = ? AND f.blob_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM organization_boards o WHERE o.board_id = b.id)) files`,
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

  function requireStorage(boardId, extraBytes) {
    const after = statement.byteService.get().bytes + extraBytes;
    if (after > storage.bytes) throw serviceFull();
    if (after <= storage.bytes - storage.reserve) return;
    const { organization_id: space, owner_id: owner } = statement.holder.get(boardId);
    if (!(space ? statement.otherSpace.get(space) : statement.otherAccount.get(owner))) return;
    const { bytes } = space ? statement.spaceBytes.get(space) : statement.ownerBytes.get(owner);
    if (bytes + extraBytes > storage.share) throw shareFull();
  }

  function change(boardId, userId, scope, inputId, inputVersion, restoring, principal) {
    const id = attachmentId(inputId);
    const expectedVersion = attachmentVersion(inputVersion);
    return transaction(() => {
      requireWriteBoard(boardId, userId, scope, principal);
      const file = row(boardId, id);
      if (!file) throw missing();
      requireOpen(boardId, userId, file);
      const time = now();
      const removed = file.deleted_at !== null;
      if (restoring && removed && (!file.blob_id || file.undo_until <= time)) throw expired();
      const alreadyApplied = restoring !== removed;
      if (alreadyApplied && (file.version === expectedVersion || file.version === expectedVersion + 1)) {
        return { file: summary(file), changed: false };
      }
      if (file.version !== expectedVersion) throw conflict('attachment_changed', 'Ce fichier a changé. Actualisez la liste.');
      if (restoring) statement.restore.run(boardId, id);
      else {
        statement.remove.run(time, time + attachmentLimits.undoMs, boardId, id);
        previews?.forget(boardId, id);
      }
      return { file: summary(row(boardId, id)), changed: true };
    });
  }

  /** Règle de l’espace pour ses invités, relue à chaque accès au contenu. */
  function requireOpen(boardId, userId, file) {
    if (blockedFor(boardId, userId)(file.media_type)) throw blockedFile();
  }

  function readActiveFile(boardId, userId, id, headOnly) {
    const file = row(boardId, id);
    if (!file || file.deleted_at !== null || file.blob_id === null) throw missing();
    requireOpen(boardId, userId, file);
    return { file: summary(file), bytes: headOnly ? null : statement.blob.get(file.blob_id).bytes };
  }

  return {
    isActive(boardId, id) {
      const file = row(boardId, id);
      return file?.deleted_at === null && file.blob_id !== null;
    },
    requireActive(boardId, userId, id) { readActiveFile(boardId, userId, id, true); },
    requireVideo(boardId, userId, id, expectedVersion) {
      const file = row(boardId, id);
      if (!file || file.deleted_at !== null || file.blob_id === null) throw missing();
      requireOpen(boardId, userId, file);
      if (expectedVersion !== undefined && file.version !== expectedVersion) {
        throw conflict('attachment_changed', 'Le fichier a changé. Ouvrez de nouveau la vidéo.');
      }
      if (!videoType(file.media_type)) {
        throw new RequestError(415, 'transcription_media_type', 'Choisissez une vidéo WebM ou MP4.');
      }
    },
    requirePdf(boardId, userId, id, expectedVersion) {
      const { file } = readActiveFile(boardId, userId, attachmentId(id), true);
      if (file.version !== attachmentVersion(expectedVersion)) throw conflict('attachment_changed', 'Ce fichier a changé. Actualisez la liste.');
      if (file.mediaType !== 'application/pdf') throw new RequestError(415, 'attachment_pages_media_type', 'Choisissez un fichier PDF.');
    },
    list(boardId, userId, principal) {
      return transaction(() => {
        const { role } = requireBoard(boardId, userId, undefined, principal);
        const time = now();
        const blocked = blockedFor(boardId, userId);
        const listed = file => ({ ...summary(file), ...(blocked(file.media_type) && { blocked: true }) });
        const deleted = role === 'owner' || role === 'editor' ? statement.deleted.all(boardId, time).map(listed) : [];
        const drawn = previews?.ids(boardId);
        const files = statement.active.all(boardId).map(listed).map(file => ({ ...file, ...(drawn?.has(file.id) && !file.blocked && { preview: true }) }));
        return { files, deleted, quota: quota(boardId, time) };
      }, 'DEFERRED');
    },
    put(boardId, userId, scope, { id: inputId, name: inputName, bytes }, principal) {
      const id = attachmentId(inputId);
      const name = attachmentName(inputName);
      const type = attachmentFormat(name).mediaType;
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
        requireStorage(boardId, data.length);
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
        return readActiveFile(boardId, userId, id, headOnly);
      }, 'DEFERRED');
    },
    transcriptionSource(boardId, userId, scope, inputId, headOnly = false, principal) {
      const id = attachmentId(inputId);
      return transaction(() => {
        requireReplication(requireWriteBoard(boardId, userId, scope, principal));
        return readActiveFile(boardId, userId, id, headOnly);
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
        previews?.copy(sourceId, file.id, targetId, id);
        copiedIds?.set(file.id, id);
      }
      return rows.length;
    },
    pruneExpired({ limit = 20, archivedBefore } = {}) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100
        || (archivedBefore !== undefined && !Number.isSafeInteger(archivedBefore))) throw new RangeError('Invalid attachment cleanup limit or cutoff');
      return transaction(() => {
        const archived = archivedBefore === undefined ? [] : statement.expiredArchive.all(archivedBefore, limit);
        for (const file of archived) {
          previews?.forget(file.board_id, file.id);
          statement.purgeFile.run(file.board_id, file.id);
        }
        const elapsed = archived.length < limit ? statement.expired.all(now(), limit - archived.length) : [];
        for (const file of elapsed) {
          previews?.forget(file.board_id, file.id);
          statement.expireBlob.run(file.board_id, file.id);
        }
        return archived.length + elapsed.length;
      });
    },
  };
}
