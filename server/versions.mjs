import { createHash, randomUUID } from 'node:crypto';
import { captureVersionObjects, captureVersionPresentation, captureVersionTableFields, createVersionTextFormatsReader,
  maximumVersionObjects, maximumVersionPresentationBytes, maximumVersionRichTextBytes,
  maximumVersionSnapshotBytes, maximumVersionTableFieldBytes, prepareAutomaticVersionBasis, prepareVersionOwnershipGeneration,
  sameAutomaticVersionClaim, versionQuotaExceeded } from './board-version-capture.mjs';
import { boardUnderRetentionHold } from './board-retention.mjs';
import { nativeGridAreasFromObjects } from './board-native-grid-areas.mjs';
import { normalizeNativeRichTextFormats, normalizeNativeTableTextFormats } from './board-native-rich-text.mjs';
import { editableRichTextLabelTypes, projectEditableLabelFormat } from './board-rich-text.mjs';
import { joinHighlights, versionHighlightBytes } from './board-text-highlights.mjs';
import { createVersionExtras, versionExtrasBytes } from './version-extras.mjs';
import { projectTableRichCellFormat } from './board-rich-table-cells.mjs';
import { maximumTimelineMilestones, timelineMilestoneBodyLimit } from './timeline-milestones.mjs';
import { hiddenStepLimit, requireNoNewCover } from './outline-covers.mjs';
import { phrase } from './phrase.mjs';
import { detachVideoAttachment, RequestError, stripCardAssignee } from './validation.mjs';
import { withTableFormulaDefinitions } from './table-field-data.mjs';

const maxVersions = 20;
const maxBoardVersionBytes = 64 * 1024 * 1024;
const automaticInterval = 60 * 60 * 1000;
const automaticLifetime = 90 * 24 * automaticInterval;
const automaticDepartureDelay = 3000;
const automaticRetryDelay = 30_000;
const automaticSweepInterval = 1000;
const maxEarlyDepartures = 1024;
const mebibyte = 1024 * 1024;

/**
 * Place des versions automatiques pour toute l’installation. Une fois pleine, la plus ancienne part, d’abord d’un tableau qui en a une plus récente.
 * `spareBytes` : ce qu’un retrait libère en plus, pour ne pas en chercher un à chaque version.
 */
export function automaticVersionLimits(env = process.env) {
  const given = env.CANEVIF_VERSIONS_MAX_MIB || '2048';
  if (!/^\d{2,7}$/u.test(given) || Number(given) < 64 || Number(given) > 1024 * 1024) {
    throw new Error('CANEVIF_VERSIONS_MAX_MIB must be a number of MiB from 64 to 1048576; 2048 when not set.');
  }
  return { perBoardCount: 90, perBoardBytes: 64 * mebibyte, totalCount: Infinity, totalBytes: Number(given) * mebibyte, spareBytes: 16 * mebibyte };
}
const isOwner = (role) => role === 'owner';

export const versionSchema = `
  CREATE TABLE IF NOT EXISTS board_versions (
    ordinal INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    board_id TEXT NOT NULL REFERENCES boards(id),
    created_by TEXT NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    revision INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    thumbnail_color TEXT NOT NULL,
    object_count INTEGER NOT NULL CHECK (object_count BETWEEN 0 AND ${maximumVersionObjects}),
    byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 2 AND ${maximumVersionSnapshotBytes}),
    snapshot TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS board_versions_by_board ON board_versions(board_id, ordinal DESC);
  CREATE TABLE IF NOT EXISTS board_version_presentations (
    version_id TEXT PRIMARY KEY REFERENCES board_versions(id) ON DELETE CASCADE,
    presentation TEXT NOT NULL CHECK (
      length(CAST(presentation AS BLOB)) <= ${maximumVersionPresentationBytes} AND json_valid(presentation)
    )
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_version_timeline_milestones (
    version_id TEXT PRIMARY KEY REFERENCES board_versions(id) ON DELETE CASCADE,
    milestones TEXT NOT NULL CHECK (length(CAST(milestones AS BLOB)) BETWEEN 2 AND ${timelineMilestoneBodyLimit}
      AND json_valid(milestones) AND json_type(milestones) = 'array' AND json_array_length(milestones) <= ${maximumTimelineMilestones})
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_version_table_fields (
    version_id TEXT PRIMARY KEY REFERENCES board_versions(id) ON DELETE CASCADE,
    layouts TEXT NOT NULL CHECK (length(CAST(layouts AS BLOB)) <= ${maximumVersionTableFieldBytes}
      AND json_valid(layouts) AND json_type(layouts) = 'array' AND json_array_length(layouts) BETWEEN 1 AND ${maximumVersionObjects})
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_version_table_text_formats (
    version_id TEXT PRIMARY KEY REFERENCES board_versions(id) ON DELETE CASCADE,
    formats TEXT NOT NULL CHECK (json_valid(formats) AND json_type(formats) = 'array'
      AND json_array_length(formats) BETWEEN 1 AND ${maximumVersionObjects}),
    byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 2 AND ${maximumVersionRichTextBytes}
      AND byte_count = octet_length(formats))
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_version_restores (
    board_id TEXT PRIMARY KEY REFERENCES boards(id),
    version_id TEXT NOT NULL REFERENCES board_versions(id)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_auto_versions (
    ordinal INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    board_id TEXT NOT NULL REFERENCES boards(id),
    name TEXT NOT NULL,
    revision INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    thumbnail_color TEXT NOT NULL,
    object_count INTEGER NOT NULL CHECK (object_count BETWEEN 0 AND ${maximumVersionObjects}),
    byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 2 AND ${maximumVersionSnapshotBytes}),
    snapshot TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS board_auto_versions_by_board ON board_auto_versions(board_id, ordinal DESC);
  CREATE INDEX IF NOT EXISTS board_auto_versions_by_age ON board_auto_versions(created_at, ordinal);
  CREATE INDEX IF NOT EXISTS board_auto_versions_sizes ON board_auto_versions(ordinal, board_id, byte_count);
  CREATE TABLE IF NOT EXISTS board_auto_version_table_fields (
    version_id TEXT PRIMARY KEY REFERENCES board_auto_versions(id) ON DELETE CASCADE,
    layouts TEXT NOT NULL CHECK (json_valid(layouts) AND json_type(layouts) = 'array'
      AND json_array_length(layouts) BETWEEN 1 AND ${maximumVersionObjects}),
    byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 2 AND ${maximumVersionTableFieldBytes}
      AND byte_count = length(CAST(layouts AS BLOB)))
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_auto_version_rich_text (
    version_id TEXT PRIMARY KEY REFERENCES board_auto_versions(id) ON DELETE CASCADE,
    formats TEXT NOT NULL CHECK (json_valid(formats) AND json_type(formats) = 'array'
      AND json_array_length(formats) BETWEEN 1 AND ${maximumVersionObjects}),
    byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 2 AND ${maximumVersionRichTextBytes}
      AND byte_count = octet_length(formats))
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_auto_version_table_text_formats (
    version_id TEXT PRIMARY KEY REFERENCES board_auto_versions(id) ON DELETE CASCADE,
    formats TEXT NOT NULL CHECK (json_valid(formats) AND json_type(formats) = 'array'
      AND json_array_length(formats) BETWEEN 1 AND ${maximumVersionObjects}),
    byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 2 AND ${maximumVersionRichTextBytes}
      AND byte_count = octet_length(formats))
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_auto_version_restores (
    board_id TEXT PRIMARY KEY REFERENCES boards(id),
    source_board_id TEXT NOT NULL REFERENCES boards(id),
    source_version_id TEXT NOT NULL,
    source_revision INTEGER NOT NULL,
    source_created_at TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_version_jobs (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    due_at INTEGER NOT NULL,
    retry_at INTEGER NOT NULL DEFAULT 0
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_version_job_leases (
    board_id TEXT PRIMARY KEY REFERENCES board_version_jobs(board_id) ON DELETE CASCADE,
    token TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_version_jobs_due ON board_version_jobs(due_at, board_id);
  CREATE TRIGGER IF NOT EXISTS board_version_mark_dirty AFTER UPDATE OF revision ON boards
    WHEN NEW.revision > OLD.revision AND NEW.archived = 0
      AND NOT EXISTS (SELECT 1 FROM board_version_jobs WHERE board_id = NEW.id)
    BEGIN
      INSERT INTO board_version_jobs (board_id, due_at)
        VALUES (NEW.id, CAST(round(unixepoch(NEW.updated_at, 'subsec') * 1000) AS INTEGER) + ${automaticInterval});
    END;
  CREATE TRIGGER IF NOT EXISTS board_version_archive AFTER UPDATE OF archived ON boards WHEN NEW.archived != 0
    BEGIN
      DELETE FROM board_version_jobs WHERE board_id = NEW.id;
    END;
`;

function versionSummary({ id, name, revision, created_at, object_count, kind }) {
  return { id, name, revision, createdAt: created_at, objectCount: object_count, ...(kind ? { kind } : {}) };
}

function automaticCutoff(time) {
  return new Date(time - automaticLifetime).toISOString();
}

/** Retire les plus anciennes versions de ce tableau jusqu’à ce que la nouvelle y tienne ; undefined si une conservation l’empêche. */
function trimBoard(rows, incomingBytes, limits) {
  const removed = [];
  let count = rows.length;
  let bytes = rows.reduce((total, row) => total + row.byte_count, 0);
  const full = () => count >= limits.perBoardCount || bytes + incomingBytes > limits.perBoardBytes;
  for (const row of rows) {
    if (!full()) break;
    if (row.held) continue;
    removed.push(row);
    count--;
    bytes -= row.byte_count;
  }
  return full() ? undefined : removed;
}

function versionTableFields(layouts) {
  return JSON.parse(layouts).map(({ objectId, fields, formulaFields, rowLayout }) => ({
    objectId, fields: formulaFields ? withTableFormulaDefinitions(fields, formulaFields) : fields,
    ...(rowLayout && { rowLayout }),
  }));
}

export function createVersions(db, {
  requireBoard, requireOrganizationSso = () => {}, requireCurrentSession, transaction, iterateObjects, createFilledBoard, requireSameOrigin, earlierBoard, recordBoard, hiddenSteps = () => [], readTags = () => [], readPresentation, readTimelineMilestones, restoreTimelineMilestones,
  readTableFields, writeVersionNoteText, boardRichText,
  now = Date.now, limits = automaticVersionLimits(),
}) {
  const ownershipGeneration = prepareVersionOwnershipGeneration(db);
  const captureTextFormats = createVersionTextFormatsReader(db);
  const versionExtras = createVersionExtras(db);
  const listVersions = db.prepare(`SELECT id, name, revision, created_at, object_count FROM board_versions
    WHERE board_id = ? ORDER BY ordinal DESC`);
  const versionUsage = db.prepare(`SELECT COUNT(*) AS count,
      COALESCE(SUM(v.byte_count + COALESCE(octet_length(p.presentation), 0) + COALESCE(octet_length(t.milestones), 0)
        + COALESCE(octet_length(f.layouts), 0) + COALESCE(c.byte_count, 0) + ${versionHighlightBytes('v')} + ${versionExtrasBytes('v')}
        + COALESCE((SELECT SUM(octet_length(json_object('objectId', r.object_id, 'format', json(r.format)))) + COUNT(*) + 1
          FROM (
            SELECT object_id, format FROM board_version_rich_text WHERE board_id = v.board_id AND version_id = v.id
            UNION ALL
            SELECT object_id, format FROM board_version_shape_rich_text WHERE board_id = v.board_id AND version_id = v.id
          ) r), 0)), 0) AS bytes
    FROM board_versions v
    LEFT JOIN board_version_presentations p ON p.version_id = v.id
    LEFT JOIN board_version_timeline_milestones t ON t.version_id = v.id
    LEFT JOIN board_version_table_fields f ON f.version_id = v.id
    LEFT JOIN board_version_table_text_formats c ON c.version_id = v.id
    WHERE v.board_id = ?`);
  const insertVersion = db.prepare(`INSERT INTO board_versions
    (id, board_id, created_by, name, revision, created_at, thumbnail_color, object_count, byte_count, snapshot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const findVersion = db.prepare(`SELECT v.id, v.name, v.revision, v.created_at, v.object_count, v.thumbnail_color, v.snapshot,
      t.milestones AS timeline_milestones, f.layouts AS table_fields
    FROM board_versions v LEFT JOIN board_version_timeline_milestones t ON t.version_id = v.id
    LEFT JOIN board_version_table_fields f ON f.version_id = v.id
    WHERE v.board_id = ? AND v.id = ?`);
  const insertTimelineMilestones = db.prepare('INSERT INTO board_version_timeline_milestones (version_id, milestones) VALUES (?, ?)');
  const insertTableFields = db.prepare('INSERT INTO board_version_table_fields (version_id, layouts) VALUES (?, ?)');
  const insertTableTextFormats = db.prepare('INSERT INTO board_version_table_text_formats (version_id, formats, byte_count) VALUES (?, ?, ?)');
  const readTableTextFormats = db.prepare('SELECT formats FROM board_version_table_text_formats WHERE version_id = ?');
  const insertPresentation = db.prepare('INSERT INTO board_version_presentations (version_id, presentation) VALUES (?, ?)');
  const findPresentation = db.prepare('SELECT presentation FROM board_version_presentations WHERE version_id = ?');
  const findShapeFormats = db.prepare('SELECT object_id, format FROM board_version_shape_rich_text WHERE board_id = ? AND version_id = ?');
  const recordRestore = db.prepare('INSERT INTO board_version_restores (board_id, version_id) VALUES (?, ?)');
  const listAutos = db.prepare(`SELECT id, name, revision, created_at, object_count, 'automatic' AS kind
    FROM board_auto_versions WHERE board_id = ? AND created_at > ? ORDER BY ordinal DESC`);
  const findAuto = db.prepare(`SELECT a.id, a.name, a.revision, a.created_at, a.object_count, a.thumbnail_color, a.snapshot,
      f.layouts AS table_fields, r.formats AS rich_text, s.formats AS shape_rich_text, 'automatic' AS kind
    FROM board_auto_versions a LEFT JOIN board_auto_version_table_fields f ON f.version_id = a.id
    LEFT JOIN board_auto_version_rich_text r ON r.version_id = a.id
    LEFT JOIN board_auto_version_shape_rich_text s ON s.version_id = a.id
    WHERE a.board_id = ? AND a.id = ? AND a.created_at > ?`);
  const recordAutoRestore = db.prepare(`INSERT INTO board_auto_version_restores
    (board_id, source_board_id, source_version_id, source_revision, source_created_at) VALUES (?, ?, ?, ?, ?)`);
  const insertAuto = db.prepare(`INSERT INTO board_auto_versions
    (id, board_id, name, revision, created_at, thumbnail_color, object_count, byte_count, snapshot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertAutoTableFields = db.prepare('INSERT INTO board_auto_version_table_fields (version_id, layouts, byte_count) VALUES (?, ?, ?)');
  const insertAutoRichText = db.prepare('INSERT INTO board_auto_version_rich_text (version_id, formats, byte_count) VALUES (?, ?, ?)');
  const insertAutoTableTextFormats = db.prepare('INSERT INTO board_auto_version_table_text_formats (version_id, formats, byte_count) VALUES (?, ?, ?)');
  const readAutoTableTextFormats = db.prepare('SELECT formats FROM board_auto_version_table_text_formats WHERE version_id = ?');
  const autoRows = `SELECT a.ordinal, a.board_id, a.byte_count + COALESCE(f.byte_count, 0)
    + COALESCE(r.byte_count, 0) + COALESCE(s.byte_count, 0) + COALESCE(c.byte_count, 0) + ${versionHighlightBytes('a')} + ${versionExtrasBytes('a')}
    - CASE WHEN r.byte_count IS NOT NULL AND s.byte_count IS NOT NULL THEN 1 ELSE 0 END AS byte_count,
    ${boardUnderRetentionHold('a.board_id')} AS held
    FROM board_auto_versions a
    LEFT JOIN board_auto_version_table_fields f ON f.version_id = a.id
    LEFT JOIN board_auto_version_rich_text r ON r.version_id = a.id
    LEFT JOIN board_auto_version_shape_rich_text s ON s.version_id = a.id
    LEFT JOIN board_auto_version_table_text_formats c ON c.version_id = a.id`;
  const boardAutos = db.prepare(`${autoRows} WHERE a.board_id = ? ORDER BY a.ordinal`);
  // Surlignages et réglages, petits, ne se comptent que par tableau : les retrouver tous demanderait de relire chaque version.
  const autoUsage = db.prepare(`SELECT (SELECT count(*) FROM board_auto_versions) AS count, ${['board_auto_versions', 'board_auto_version_table_fields',
    'board_auto_version_rich_text', 'board_auto_version_shape_rich_text', 'board_auto_version_table_text_formats']
    .map(table => `(SELECT COALESCE(SUM(byte_count), 0) FROM ${table})`).join(' + ')} AS bytes`);
  const oldest = condition => db.prepare(`${autoRows} WHERE a.ordinal > ? AND a.board_id <> ? AND NOT ${boardUnderRetentionHold('a.board_id')}${condition}
    ORDER BY a.ordinal LIMIT 64`);
  // Chaque tableau garde sa dernière version tant qu’un autre peut en céder une plus ancienne.
  const oldestOthers = [oldest(' AND EXISTS (SELECT 1 FROM board_auto_versions later WHERE later.board_id = a.board_id AND later.ordinal > a.ordinal)'), oldest('')];
  const deleteAuto = db.prepare('DELETE FROM board_auto_versions WHERE ordinal = ?');
  const findExpiredAuto = db.prepare(`SELECT ordinal, board_id FROM board_auto_versions WHERE created_at <= ?
    AND NOT ${boardUnderRetentionHold('board_auto_versions.board_id')} ORDER BY created_at, ordinal LIMIT 1`);
  const nextJob = db.prepare(`SELECT board_id FROM board_version_jobs WHERE due_at <= ? AND retry_at <= ?
    ORDER BY due_at, board_id LIMIT 1`);
  const findJob = db.prepare(`SELECT b.archived, b.revision, b.thumbnail_color, j.retry_at
    FROM board_version_jobs j JOIN boards b ON b.id = j.board_id WHERE j.board_id = ?`);
  const deferJob = db.prepare('UPDATE board_version_jobs SET retry_at = ? WHERE board_id = ?');
  const completeJob = db.prepare('DELETE FROM board_version_jobs WHERE board_id = ?');
  const automaticBasis = prepareAutomaticVersionBasis(db);
  const claimJob = db.prepare(`INSERT INTO board_version_job_leases (board_id, token) VALUES (?, ?)
    ON CONFLICT (board_id) DO UPDATE SET token = excluded.token`);
  const scheduleNextJob = db.prepare('UPDATE board_version_jobs SET due_at = ?, retry_at = 0 WHERE board_id = ?');
  const clearJobLease = db.prepare('DELETE FROM board_version_job_leases WHERE board_id = ?');

  function versionForBoard(boardId, versionId) {
    const version = versionId.startsWith('auto-')
      ? findAuto.get(boardId, versionId, automaticCutoff(now()))
      : findVersion.get(boardId, versionId);
    if (!version) throw new RequestError(404, 'version_not_found', 'Version introuvable.');
    return version;
  }

  function versionRichText(boardId, version, objects) {
    const formats = version.kind === 'automatic'
      ? [...JSON.parse(version.rich_text ?? '[]'), ...JSON.parse(version.shape_rich_text ?? '[]')]
      : [...Array.from(boardRichText.version(boardId, version.id), ([objectId, format]) => ({ objectId, format })),
        ...findShapeFormats.all(boardId, version.id).map(({ object_id: objectId, format }) => ({ objectId, format: JSON.parse(format) }))];
    const marked = boardRichText.highlights.version(boardId, version.id);
    if (!marked.size) return normalizeNativeRichTextFormats(formats, objects, { shapeLabels: true });
    const byId = new Map(formats.map(({ objectId, format }) => [objectId, format]));
    for (const { id, text } of objects) {
      const format = joinHighlights(byId.get(id) ?? null, marked.get(id), text);
      if (format) byId.set(id, format);
    }
    return normalizeNativeRichTextFormats(Array.from(byId, ([objectId, format]) => ({ objectId, format })), objects, { shapeLabels: true });
  }

  function previewRichText(boardId, version, objects, shapeLabels, highlights) {
    const formats = versionRichText(boardId, version, objects).flatMap(({ objectId, format }) => {
      const shown = projectEditableLabelFormat(format, { highlights });
      return shown ? [{ objectId, format: shown }] : [];
    });
    if (shapeLabels || !formats.length) return formats;
    const visible = new Set(objects.filter(({ type }) => editableRichTextLabelTypes.includes(type)).map(({ id }) => id));
    return formats.filter(({ objectId }) => visible.has(objectId));
  }

  function versionTableTextFormats(version, objects, tableFields) {
    const stored = (version.kind === 'automatic' ? readAutoTableTextFormats : readTableTextFormats).get(version.id);
    return stored ? normalizeNativeTableTextFormats(JSON.parse(stored.formats), objects, tableFields) : [];
  }

  function forgetVersionRows(boardId) {
    boardRichText.highlights.forgetVersions(boardId);
    versionExtras.forget(boardId);
  }

  function remainingManualBytes(boardId) {
    const { count, bytes } = versionUsage.get(boardId);
    if (count >= maxVersions || maxBoardVersionBytes - bytes < 2) throw versionQuotaExceeded();
    return maxBoardVersionBytes - bytes;
  }

  function writeNamedVersion(boardId, userId, name, capture, liveRevision, byteBudget, id = randomUUID()) {
    const { revision, thumbnailColor, snapshot, bytes, objectCount, presentation, milestones, tableFields, richText, tableTextFormats, highlights, extras } = capture;
    const cellBytes = Buffer.byteLength(tableTextFormats ?? '');
    if (bytes + Buffer.byteLength(presentation ?? '') + Buffer.byteLength(milestones)
      + Buffer.byteLength(tableFields ?? '') + Buffer.byteLength(richText ?? '') + cellBytes + Buffer.byteLength(highlights ?? '')
      + Buffer.byteLength(extras ?? '') > byteBudget) throw versionQuotaExceeded();
    const createdAt = new Date(now()).toISOString();
    insertVersion.run(id, boardId, userId, name, revision, createdAt, thumbnailColor, objectCount, bytes, snapshot);
    if (presentation) insertPresentation.run(id, presentation);
    insertTimelineMilestones.run(id, milestones);
    if (tableFields) insertTableFields.run(id, tableFields);
    if (richText) boardRichText.writeVersionFormats(boardId, id, JSON.parse(richText));
    if (tableTextFormats) insertTableTextFormats.run(id, tableTextFormats, cellBytes);
    boardRichText.highlights.writeVersion(boardId, id, highlights);
    versionExtras.write(boardId, id, extras);
    if (liveRevision === revision) completeJob.run(boardId);
    return { id, name, revision, createdAt, objectCount };
  }

  const automaticBudget = Math.min(limits.perBoardBytes, limits.totalBytes);

  /** Les versions à retirer pour que celle-ci tienne, dans ce tableau puis dans l’installation ; undefined si elle ne peut pas tenir. */
  function makeRoom(boardId, incomingBytes) {
    const mine = boardAutos.all(boardId);
    const removed = trimBoard(mine, incomingBytes, limits);
    if (!removed) return undefined;
    let { count, bytes } = autoUsage.get();
    for (const row of removed) { count--; bytes -= row.byte_count; }
    const full = (spare = 0) => count >= limits.totalCount || bytes + incomingBytes + spare > limits.totalBytes;
    if (!full()) return removed;
    const chosen = new Set(removed.map(({ ordinal }) => ordinal));
    const take = row => {
      if (row.held || chosen.has(row.ordinal)) return;
      chosen.add(row.ordinal);
      removed.push(row);
      count--;
      bytes -= row.byte_count;
    };
    function* others(statement) {
      for (let after = 0, rows; (rows = statement.all(after, boardId)).length; after = rows.at(-1).ordinal) yield* rows;
    }
    const spare = limits.spareBytes ?? 0;
    for (const row of others(oldestOthers[0])) { if (!full(spare)) break; take(row); }
    for (const rows of [mine, others(oldestOthers[1])]) for (const row of rows) { if (!full()) break; take(row); }
    return full() ? undefined : removed;
  }

  function writeAutomaticVersion(boardId, time, capture) {
    const { revision, thumbnailColor, snapshot, bytes, objectCount, tableFields, richText, tableTextFormats, highlights, extras } = capture;
    const fieldBytes = Buffer.byteLength(tableFields ?? '');
    const richTextBytes = Buffer.byteLength(richText ?? '');
    const cellBytes = Buffer.byteLength(tableTextFormats ?? '');
    const capturedBytes = bytes + fieldBytes + richTextBytes + cellBytes + Buffer.byteLength(highlights ?? '') + Buffer.byteLength(extras ?? '');
    if (capturedBytes > automaticBudget) return [];
    const replacements = makeRoom(boardId, capturedBytes);
    if (!replacements) return [];
    const changedBoards = new Set([boardId]);
    for (const row of replacements) {
      deleteAuto.run(row.ordinal);
      changedBoards.add(row.board_id);
    }
    const createdAt = new Date(time).toISOString();
    const name = `Version automatique · ${createdAt.slice(0, 16).replace('T', ' ')} UTC`;
    const id = `auto-${randomUUID()}`;
    insertAuto.run(id, boardId, name, revision, createdAt, thumbnailColor, objectCount, bytes, snapshot);
    if (tableFields) insertAutoTableFields.run(id, tableFields, fieldBytes);
    if (richText) insertAutoRichText.run(id, richText, richTextBytes);
    if (tableTextFormats) insertAutoTableTextFormats.run(id, tableTextFormats, cellBytes);
    boardRichText.highlights.writeVersion(boardId, id, highlights);
    versionExtras.write(boardId, id, extras);
    for (const other of changedBoards) if (other !== boardId) forgetVersionRows(other);
    return changedBoards;
  }

  function savedBefore(boardId, requestId) {
    const version = requestId && findVersion.get(boardId, requestId);
    return version ? versionSummary(version) : undefined;
  }

  /** Une version d’avant ne gardait le fond du tableau qu’avec une zone à présenter. */
  function earlierBackground(version) {
    const stored = version.kind === 'automatic' ? undefined : findPresentation.get(version.id);
    return stored && JSON.parse(stored.presentation).background;
  }

  function namedCaptureAccess(boardId, userId, sessionHash, principal) {
    requireCurrentSession(userId, sessionHash, Date.now());
    const board = requireBoard(boardId, userId, isOwner, principal?.sessionHash === sessionHash ? principal : undefined);
    return { board, anchor: { ownerId: board.owner_id, draftScope: board.draft_scope,
      ownershipGeneration: ownershipGeneration.get(boardId).generation } };
  }

  return {
    list(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, isOwner, principal);
        const manual = listVersions.all(boardId);
        const automatic = listAutos.all(boardId, automaticCutoff(now()));
        const versions = automatic.length ? [...manual, ...automatic].sort((left, right) => right.created_at.localeCompare(left.created_at)) : manual;
        return versions.map(versionSummary);
      }, 'DEFERRED');
    },
    preview(boardId, userId, versionId, principal, { textFormats = false, shapeLabels = false, tableTextFormats = false, tableTextLinks = false, highlights = false, textBackgrounds = false } = {}) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, isOwner, principal);
        const version = versionForBoard(boardId, versionId);
        const stored = version.kind === 'automatic' ? null : findPresentation.get(version.id);
        const objects = JSON.parse(version.snapshot).map(object => detachVideoAttachment(stripCardAssignee(object)));
        const tableFields = typeof version.table_fields === 'string' ? versionTableFields(version.table_fields) : undefined;
        const { textBackgrounds: painted, background, milestones } = versionExtras.read(boardId, version.id, objects);
        const result = { version: versionSummary(version), objects,
          ...(textBackgrounds && painted.length && { textBackgrounds: painted }), ...(textBackgrounds && background && { background }),
          ...(stored && { presentation: JSON.parse(stored.presentation) }),
          ...(tableFields && { tableFields }),
          ...(typeof version.timeline_milestones === 'string' ? { timelineMilestones: JSON.parse(version.timeline_milestones) }
            : textBackgrounds && milestones && { timelineMilestones: milestones }),
          ...(textFormats && { textFormats: previewRichText(boardId, version, objects, shapeLabels, highlights), ...(shapeLabels && { shapeLabels }) }),
          ...(tableTextFormats && { tableTextFormats: versionTableTextFormats(version, objects, tableFields).flatMap(({ objectId, format }) => {
            const projected = projectTableRichCellFormat(format, { cellLists: true, cellLinks: tableTextLinks });
            return projected ? [{ objectId, format: projected }] : [];
          }) }) };
        requireOrganizationSso(board.organization_id, userId, principal);
        return result;
      }, 'DEFERRED');
    },
    /** La version qu’une même demande a déjà enregistrée sur ce tableau : son identifiant est celui de la demande. */
    earlier(boardId, userId, requestId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, isOwner, principal);
        return savedBefore(boardId, requestId);
      }, 'DEFERRED');
    },
    save(boardId, userId, name, principal, requestId) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, isOwner, principal);
        const byteBudget = remainingManualBytes(boardId);
        const milestones = readTimelineMilestones(boardId);
        const objects = captureVersionObjects(iterateObjects(boardId), byteBudget - Buffer.byteLength(milestones));
        const tableFields = captureVersionTableFields(readTableFields(boardId));
        const presentation = captureVersionPresentation(readPresentation?.(boardId, objects.snapshot), objects.objectCount);
        const formats = captureTextFormats(boardId, byteBudget - objects.bytes - Buffer.byteLength(milestones)
          - Buffer.byteLength(tableFields ?? '') - Buffer.byteLength(presentation ?? ''));
        const version = writeNamedVersion(boardId, userId, name, { ...objects, revision: board.revision,
          thumbnailColor: board.thumbnail_color, presentation, milestones, tableFields, ...formats }, board.revision, byteBudget, requestId);
        requireOrganizationSso(board.organization_id, userId, principal);
        return version;
      });
    },
    prepareNamedCapture(boardId, userId, sessionHash, principal) {
      return transaction(() => ({ anchor: namedCaptureAccess(boardId, userId, sessionHash, principal).anchor,
        byteBudget: remainingManualBytes(boardId) }), 'DEFERRED');
    },
    saveNamedCapture(boardId, userId, sessionHash, name, anchor, capture, principal, requestId) {
      return transaction(() => {
        const scopedPrincipal = principal?.sessionHash === sessionHash ? principal : undefined;
        const current = namedCaptureAccess(boardId, userId, sessionHash, scopedPrincipal);
        if (anchor.ownerId !== userId || current.anchor.ownerId !== anchor.ownerId ||
          current.anchor.draftScope !== anchor.draftScope || current.anchor.ownershipGeneration !== anchor.ownershipGeneration ||
          current.board.revision < capture.revision) {
          throw new RequestError(409, 'version_capture_changed', 'Le tableau a changé de propriétaire ou a été restauré. Relancez la capture.');
        }
        const version = savedBefore(boardId, requestId)
          ?? writeNamedVersion(boardId, userId, name, capture, current.board.revision, remainingManualBytes(boardId), requestId);
        requireOrganizationSso(current.board.organization_id, userId, scopedPrincipal);
        return version;
      });
    },
    restoreNoteText(boardId, userId, sessionHash, versionId, input, principal) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        if (principal?.kind !== 'member' || principal.accountId !== userId || principal.sessionHash !== sessionHash
          || principal.accountPins?.length !== 1 || principal.accountPins[0] !== userId) {
          throw new RequestError(403, 'version_account_changed', 'Le compte actif a changé. Rouvrez la version.');
        }
        const board = requireBoard(boardId, userId, isOwner, principal);
        if (!board.draft_scope || board.draft_scope !== input.draftScope) {
          throw new RequestError(403, 'write_scope_changed', 'Les droits d’édition ont changé. Rouvrez le tableau.');
        }
        const result = writeVersionNoteText(board, userId, versionId, input, () => {
          const version = versionForBoard(boardId, versionId);
          const objects = JSON.parse(version.snapshot);
          const note = objects.find(object => object.id === input.objectId && object.type === 'sticky');
          if (!note) throw new RequestError(404, 'version_note_not_found', 'Ce post-it n’est pas présent dans la version.');
          const richText = versionRichText(boardId, version, objects).find(entry => entry.objectId === note.id);
          return { text: note.text ?? '', format: richText?.format ?? null, revision: version.revision };
        });
        requireOrganizationSso(board.organization_id, userId, principal);
        return result;
      });
    },
    restore(boardId, userId, versionId, name, principal, requestId, parts) {
      const digest = requestId && createHash('sha256').update(JSON.stringify(['version', boardId, versionId, name ?? null])).digest('hex');
      const authorized = () => {
        const source = requireBoard(boardId, userId, isOwner, principal);
        return { source, version: versionForBoard(boardId, versionId) };
      };
      let startedIn;
      let extras;
      let present;
      let covered;
      return createFilledBoard({ check() {
        const earlier = requestId && earlierBoard(userId, requestId, digest, principal);
        if (earlier) return earlier;
        authorized();
        return undefined;
      }, content() {
        const { source, version } = authorized();
        startedIn = source.organization_id;
        const copyName = name ?? `${version.name.slice(0, 112).trimEnd()} (copie)`;
        const objects = JSON.parse(version.snapshot);
        present = new Set(objects.map(({ id }) => id));
        covered = hiddenSteps(boardId).filter(id => present.has(id));
        // Refuser plutôt qu’en laisser à découvert.
        if (covered.length > hiddenStepLimit) {
          throw new RequestError(409, 'version_hidden_limit', phrase('Cette version ramènerait plus de {max} étapes masquées : elle ne peut pas être rouverte.', { max: hiddenStepLimit }));
        }
        const payloads = objects.map(object => JSON.stringify(object));
        const tableFields = typeof version.table_fields === 'string' ? versionTableFields(version.table_fields) : undefined;
        const columnLayouts = tableFields && new Map(tableFields.map(({ objectId, ...layout }) => [objectId, layout]));
        extras = versionExtras.read(boardId, version.id, objects);
        const richTextFormats = new Map(versionRichText(boardId, version, objects).map(({ objectId, format }) => [objectId, format]));
        const richCellFormats = new Map(versionTableTextFormats(version, objects, tableFields).map(({ objectId, format }) => [objectId, format]));
        return [userId, copyName, payloads, {
          thumbnailColor: version.thumbnail_color, organizationId: source.organization_id, auditType: 'board.version_restored',
          classificationSourceId: boardId, columnLayouts, richTextFormats, richCellFormats, gridAreas: nativeGridAreasFromObjects(objects),
          stickyTags: readTags(boardId), textBackgrounds: extras.textBackgrounds, background: extras.background ?? earlierBackground(version),
          // Une étape masquée aujourd’hui le reste dans la copie, même si la version date d’avant.
          hiddenSteps: covered,
        }];
      }, after(board) {
        const { source, version } = authorized();
        requireSameOrigin(startedIn, source);
        requireNoNewCover(covered, hiddenSteps(boardId).filter(id => present.has(id)));
        if (version.kind === 'automatic') {
          if (extras.milestones) restoreTimelineMilestones(board.id, JSON.stringify(extras.milestones));
          recordAutoRestore.run(board.id, boardId, versionId, version.revision, version.created_at);
        } else {
          if (typeof version.timeline_milestones === 'string') restoreTimelineMilestones(board.id, version.timeline_milestones);
          recordRestore.run(board.id, versionId);
        }
        requireOrganizationSso(source.organization_id, userId, principal);
        if (requestId) recordBoard(userId, requestId, digest, board.id);
        return board;
      } }, parts);
    },
    nextAutomatic(time) { return nextJob.get(time, time)?.board_id; },
    deferAutomatic(boardId, time) { deferJob.run(time, boardId); },
    expireAutomatic(time) {
      const cutoff = automaticCutoff(time);
      if (!findExpiredAuto.get(cutoff)) return undefined;
      return transaction(() => {
        const expired = findExpiredAuto.get(cutoff);
        if (!expired) return undefined;
        deleteAuto.run(expired.ordinal);
        forgetVersionRows(expired.board_id);
        return expired.board_id;
      });
    },
    claimAutomatic(boardId, time, { early = false } = {}) {
      return transaction(() => {
        const current = automaticBasis.get(boardId);
        if (!current || current.retryAt > time || (!early && current.dueAt > time)) return undefined;
        const { ownerId, draftScope, ownershipGeneration, dueAt } = current;
        const retryAt = time + automaticRetryDelay;
        const token = randomUUID();
        deferJob.run(retryAt, boardId);
        claimJob.run(boardId, token);
        return { anchor: { ownerId, draftScope, ownershipGeneration, dueAt, retryAt, token }, byteBudget: automaticBudget };
      });
    },
    saveAutomaticCapture(boardId, time, anchor, capture) {
      return transaction(() => {
        const current = automaticBasis.get(boardId);
        if (!sameAutomaticVersionClaim(current, anchor) || current.revision < capture.revision || now() >= anchor.retryAt) return [];
        const changed = capture.oversized ? [] : writeAutomaticVersion(boardId, time, capture);
        if (current.revision === capture.revision) completeJob.run(boardId);
        else {
          scheduleNextJob.run(time + automaticInterval, boardId);
          clearJobLease.run(boardId);
        }
        return changed;
      });
    },
    captureAutomatic(boardId, time) {
      return transaction(() => {
        const board = findJob.get(boardId);
        if (!board || board.retry_at > time) return [];
        completeJob.run(boardId);
        if (board.archived) return [];
        let content;
        let tableFields;
        let formats;
        try {
          content = captureVersionObjects(iterateObjects(boardId), automaticBudget);
          tableFields = captureVersionTableFields(readTableFields(boardId));
          formats = captureTextFormats(boardId, automaticBudget - content.bytes - Buffer.byteLength(tableFields ?? ''), { withMilestones: true });
        } catch (error) {
          if (error instanceof RequestError && ['version_too_large', 'version_quota'].includes(error.code)) return [];
          throw error;
        }
        return writeAutomaticVersion(boardId, time, { ...content, revision: board.revision, thumbnailColor: board.thumbnail_color, tableFields, ...formats });
      });
    },
  };
}

function scheduleAutomaticTick(tick, interval) {
  const timer = setInterval(tick, interval).unref();
  return () => clearInterval(timer);
}

export function startAutomaticVersions(versions, {
  now = Date.now, schedule = scheduleAutomaticTick, onChange, captureExecutor, maintenanceAllowed = () => true, tends = () => true,
}) {
  const departures = new Map();
  const lifetime = captureExecutor ? new AbortController() : null;
  let closed = false;
  let inFlight;

  function select(time) {
    // Plusieurs pods : un seul suit les échéances communes ; chacun garde les départs de ses propres salles.
    const dueBoard = tends() ? versions.nextAutomatic(time) : undefined;
    if (dueBoard) return { boardId: dueBoard, departure: departures.get(dueBoard), early: false };
    for (const [boardId, departure] of departures) {
      if (departure.readyAt <= time) return { boardId, departure, early: true };
    }
  }

  function finishDeparture(boardId, departure, retryAt) {
    if (!departure || departures.get(boardId) !== departure) return;
    if (retryAt === undefined) departures.delete(boardId);
    else departures.set(boardId, { readyAt: retryAt });
  }

  function finishTick(time, changed) {
    try {
      const expiredBoard = tends() ? versions.expireAutomatic(time) : undefined;
      if (expiredBoard) changed.add(expiredBoard);
    } catch (error) {
      console.error('Canevif automatic version cleanup:', error.code ?? error.name);
    }
    try {
      for (const changedBoard of changed) onChange(changedBoard);
    } catch (error) {
      console.error('Canevif automatic version notification:', error.code ?? error.name);
    }
  }

  async function captureInWorker({ boardId, departure }, time, { anchor, byteBudget }) {
    const changed = new Set();
    try {
      const capture = await captureExecutor.captureAutomatic(boardId, anchor, { byteBudget, signal: lifetime.signal });
      if (closed || !maintenanceAllowed()) return;
      for (const changedBoard of versions.saveAutomaticCapture(boardId, time, anchor, capture)) changed.add(changedBoard);
      finishDeparture(boardId, departure);
    } catch (error) {
      if (closed) return;
      if (error.code !== 'version_capture_changed') console.error('Canevif automatic version:', error.code ?? error.name);
      // The existing lease is also the durable retry; never defer a replacement job.
      finishDeparture(boardId, departure, anchor.retryAt);
    } finally {
      inFlight = undefined;
      if (!closed && maintenanceAllowed()) finishTick(time, changed);
    }
  }

  function tick() {
    if (closed || !maintenanceAllowed()) return;
    if (inFlight) return inFlight;
    const time = now();
    const changed = new Set();
    let selected;
    try {
      if (!captureExecutor || captureExecutor.automaticAvailable()) selected = select(time);
      if (selected) {
        const { boardId, departure, early } = selected;
        if (captureExecutor) {
          const claim = versions.claimAutomatic(boardId, time, { early });
          if (claim) {
            inFlight = captureInWorker(selected, time, claim);
            return inFlight;
          }
        } else {
          for (const changedBoard of versions.captureAutomatic(boardId, time)) changed.add(changedBoard);
        }
        finishDeparture(boardId, departure);
      }
    } catch (error) {
      console.error('Canevif automatic version:', error.code ?? error.name);
      if (selected) {
        const { boardId, departure } = selected;
        const retryAt = time + automaticRetryDelay;
        finishDeparture(boardId, departure, retryAt);
        if (!captureExecutor) {
          try { versions.deferAutomatic(boardId, retryAt); } catch (retryError) {
            console.error('Canevif automatic version retry:', retryError.code ?? retryError.name);
          }
        }
      }
    }
    finishTick(time, changed);
  }

  const stop = schedule(tick, automaticSweepInterval);
  return {
    editorConnected(boardId) { departures.delete(boardId); },
    editorDeparted(boardId) {
      if (!closed && departures.size < maxEarlyDepartures) departures.set(boardId, { readyAt: now() + automaticDepartureDelay });
    },
    close() {
      closed = true;
      stop();
      lifetime?.abort();
      departures.clear();
    },
  };
}
