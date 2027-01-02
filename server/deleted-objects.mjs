import { identifier, invalid, requireRecord } from './validation.mjs';
import { createParkedRemains } from './whole-return.mjs';

export const deletedObjectRecoveryWindowMs = 30 * 60 * 1000;
const maxItemBytes = 8 * 1024 * 1024;
/**
 * Les totaux valent pour toute l’installation, et la plus ancienne copie part la première, de quelque tableau qu’elle vienne : trop bas, l’activité
 * des uns prive les autres de « Récupérer » avant les 30 minutes promises. Ici, trente-six suppressions par seconde sans relâche.
 */
const retention = { boardCount: 100, boardBytes: 32 * 1024 * 1024, totalCount: 65_536, totalBytes: 1024 * 1024 * 1024 };
const expiryBatchCount = 64;
const sweepEvery = 5 * 60 * 1000;

export const deletedObjectSchema = `
  CREATE TABLE IF NOT EXISTS board_object_preimages (
    ordinal INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id),
    object_id TEXT NOT NULL,
    delete_revision INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 2 AND ${maxItemBytes}),
    payload TEXT NOT NULL,
    UNIQUE (board_id, object_id),
    UNIQUE (board_id, delete_revision),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX IF NOT EXISTS board_object_preimages_expiry ON board_object_preimages(expires_at, ordinal, byte_count);
  CREATE INDEX IF NOT EXISTS board_object_preimages_sizes ON board_object_preimages(ordinal, byte_count);
  CREATE INDEX IF NOT EXISTS board_object_preimages_by_board ON board_object_preimages(board_id, ordinal, byte_count);
  CREATE TABLE IF NOT EXISTS board_object_recovery_totals (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    item_count INTEGER NOT NULL CHECK (item_count >= 0),
    bytes INTEGER NOT NULL CHECK (bytes >= 0)
  ) STRICT;
  INSERT OR IGNORE INTO board_object_recovery_totals (id, item_count, bytes)
    SELECT 1, COUNT(*), COALESCE(SUM(byte_count), 0) FROM board_object_preimages;
  CREATE TRIGGER IF NOT EXISTS board_object_preimages_added AFTER INSERT ON board_object_preimages
    BEGIN
      UPDATE board_object_recovery_totals SET item_count = item_count + 1, bytes = bytes + NEW.byte_count WHERE id = 1;
    END;
  CREATE TRIGGER IF NOT EXISTS board_object_preimages_removed AFTER DELETE ON board_object_preimages
    BEGIN
      UPDATE board_object_recovery_totals SET item_count = item_count - 1, bytes = bytes - OLD.byte_count WHERE id = 1;
    END;
`;

export function historyFilter(params) {
  const filters = params.getAll('kind');
  if (!filters.length || (filters.length === 1 && filters[0] === '')) return false;
  if (filters.length !== 1 || filters[0] !== 'deleted') throw invalid('Filtre d’historique invalide.');
  return true;
}

/** Révision avant laquelle reprendre le journal ; sans elle, il commence à la plus récente. */
export function historyBefore(params) {
  const [before, ...others] = params.getAll('before');
  if (before === undefined) return undefined;
  if (params.getAll('kind').some(Boolean)) throw invalid('La liste des suppressions ne se reprend pas à une révision.');
  const revision = Number(before);
  if (others.length || !/^[1-9]\d{0,15}$/.test(before) || !Number.isSafeInteger(revision)) throw invalid('Révision de reprise invalide.');
  return revision;
}

/** Lignes du journal rendues à la fois. */
export const historyPage = 100;

const plainColor = /^#[\da-f]{3,8}$/i;
const visibleColor = (fill, color) => [fill, color].find(value => typeof value === 'string' && plainColor.test(value));

/** Ce qu’il faut pour nommer un objet et en dessiner la vignette, sans son texte. */
export function describedObject(object) {
  if (!object?.type) return undefined;
  const color = visibleColor(object.fill, object.color);
  return { type: object.type, ...(color && { color }), ...(object.shape && { shape: object.shape }), ...(object.mindMapParentId !== undefined && { mindMap: true }) };
}

export function deletedObjectRestoreInput(revision, input) {
  if (!/^[1-9]\d{0,15}$/.test(revision) || !Number.isSafeInteger(Number(revision))) {
    throw invalid('Révision de suppression invalide.');
  }
  const { operationId, draftScope } = requireRecord(input);
  return { deletionRevision: Number(revision), operationId: identifier(operationId), draftScope: identifier(draftScope) };
}

/** La dernière copie à retirer pour laisser la place, et ce que ces retraits libèrent. */
function eviction({ item_count, bytes }, incoming, maxCount, maxBytes, rows) {
  if (item_count < maxCount && bytes + incoming <= maxBytes) return undefined;
  let count = 0;
  let freed = 0;
  for (const row of rows()) {
    count++;
    freed += row.byte_count;
    if (item_count - count < maxCount && bytes - freed + incoming <= maxBytes) return { ordinal: row.ordinal, count, bytes: freed };
  }
  throw new Error('Inconsistent deleted-object recovery usage');
}

export function createDeletedObjectRecovery(db, transaction, { now = Date.now, limits = retention } = {}) {
  const remains = createParkedRemains(db);
  let sweptAt = -Infinity;
  const boardUsage = db.prepare(`SELECT COUNT(*) AS item_count, COALESCE(SUM(byte_count), 0) AS bytes
    FROM board_object_preimages INDEXED BY board_object_preimages_by_board WHERE board_id = ?`);
  const totals = db.prepare('SELECT item_count, bytes FROM board_object_recovery_totals WHERE id = 1');
  const boardOldest = db.prepare(`SELECT ordinal, byte_count FROM board_object_preimages INDEXED BY board_object_preimages_by_board
    WHERE board_id = ? ORDER BY ordinal`);
  const globalOldest = db.prepare(`SELECT ordinal, byte_count FROM board_object_preimages INDEXED BY board_object_preimages_sizes
    WHERE ordinal > ? ORDER BY ordinal LIMIT 256`);
  const trimBoard = db.prepare('DELETE FROM board_object_preimages WHERE board_id = ? AND ordinal <= ?');
  const trimGlobal = db.prepare('DELETE FROM board_object_preimages WHERE ordinal <= ?');
  const insert = db.prepare(`INSERT INTO board_object_preimages (board_id, object_id, delete_revision, expires_at, byte_count, payload)
    VALUES (?, ?, ?, ?, ?, ?)`);
  const find = db.prepare(`SELECT r.object_id, r.payload FROM board_object_preimages r
    JOIN board_objects o ON o.board_id = r.board_id AND o.id = r.object_id
    WHERE r.board_id = ? AND r.delete_revision = ? AND r.expires_at > ? AND o.deleted = 1 AND o.created_revision < r.delete_revision`);
  const describe = db.prepare(`SELECT json_extract(payload, '$.type') AS type, json_extract(payload, '$.shape') AS shape,
    json_extract(payload, '$.fill') AS fill, json_extract(payload, '$.color') AS color, json_type(payload, '$.mindMapParentId') AS parent FROM board_object_preimages WHERE board_id = ? AND delete_revision = ?`);
  // Une copie gardée ne change jamais et peut peser lourd : le journal, relu toutes les deux secondes, ne la lit qu’une fois.
  const descriptions = new Map();
  const latest = db.prepare(`SELECT delete_revision FROM board_object_preimages
    WHERE board_id = ? AND object_id = ? AND expires_at > ?`);
  const clearObject = db.prepare('DELETE FROM board_object_preimages WHERE board_id = ? AND object_id = ?');
  const clearBoard = db.prepare('DELETE FROM board_object_preimages WHERE board_id = ?');
  const firstExpired = db.prepare('SELECT 1 FROM board_object_preimages WHERE expires_at <= ? LIMIT 1');
  const expired = db.prepare(`SELECT ordinal, board_id, byte_count FROM board_object_preimages WHERE expires_at <= ?
    ORDER BY expires_at, ordinal LIMIT ?`);
  const removeOne = db.prepare('DELETE FROM board_object_preimages WHERE ordinal = ?');

  /** Les plus anciennes copies connues, puis celles que ce lot vient lui-même d’ajouter, dont le rang se relit. */
  function* oldestOf(room, boardId) {
    room.oldest ??= boardOldest.all(boardId);
    const known = room.oldest.length;
    yield* room.oldest;
    room.oldest = boardOldest.all(boardId);
    yield* room.oldest.slice(known);
  }

  /** Les plus anciennes de toute l’installation, lues par pages : il suffit souvent d’en retirer une. */
  function* oldestOfAll() {
    for (let after = -1, rows; (rows = globalOldest.all(after)).length; after = rows.at(-1).ordinal) yield* rows;
  }

  return {
    now,
    remains,
    expiry: () => now() + deletedObjectRecoveryWindowMs,
    /**
     * `room` appartient au lot qui supprime plusieurs objets d’un tableau dans une même transaction : la place restante,
     * lue au premier objet, se suit ensuite par le calcul au lieu de se relire à chacun. Rend vrai si la copie est gardée.
     */
    capture(boardId, objectId, deleteRevision, payload, extraBytes = 0, room = undefined) {
      const bytes = Buffer.byteLength(payload) + extraBytes;
      if (bytes > Math.min(maxItemBytes, limits.boardBytes, limits.totalBytes)) return false;
      const board = room?.board ?? { ...boardUsage.get(boardId) };
      const total = room?.total ?? { ...totals.get() };
      const adjust = ({ count, bytes: size }, ...usages) => { for (const usage of usages) { usage.item_count += count; usage.bytes += size; } };
      const forBoard = eviction(board, bytes, limits.boardCount, limits.boardBytes, () => room ? oldestOf(room, boardId) : boardOldest.iterate(boardId));
      if (forBoard) {
        if (!room || (room.remains ??= remains.any(boardId))) remains.oldestOfBoard(boardId, forBoard.ordinal);
        trimBoard.run(boardId, forBoard.ordinal);
        adjust({ count: -forBoard.count, bytes: -forBoard.bytes }, board, total);
        room?.oldest.splice(0, forBoard.count);
      }
      const forGlobal = eviction(total, bytes, limits.totalCount, limits.totalBytes, oldestOfAll);
      if (forGlobal) {
        remains.oldest(forGlobal.ordinal);
        trimGlobal.run(forGlobal.ordinal);
      }
      insert.run(boardId, objectId, deleteRevision, now() + deletedObjectRecoveryWindowMs, bytes, payload);
      if (!room) return true;
      adjust({ count: 1, bytes }, board, total);
      // Une copie retirée pour tout le service peut venir de ce tableau : relire.
      Object.assign(room, forGlobal ? { board: undefined, total: undefined, oldest: undefined } : { board, total });
      return true;
    },
    find(boardId, deleteRevision, cutoff = now()) { return find.get(boardId, deleteRevision, cutoff); },
    /** Type d’un objet supprimé dont la copie est encore gardée. */
    describe(boardId, deleteRevision) {
      const key = `${boardId}:${deleteRevision}`;
      let description = descriptions.get(key);
      if (!description) {
        const found = describe.get(boardId, deleteRevision);
        if (!found?.type) return undefined;
        const color = visibleColor(found.fill, found.color);
        description = { type: found.type, ...(color && { color }), ...(found.shape && { shape: found.shape }), ...(found.parent && { mindMap: true }) };
        if (descriptions.size >= 5_000) descriptions.delete(descriptions.keys().next().value);
        descriptions.set(key, description);
      }
      return description;
    },
    latestRevision(boardId, objectId, cutoff = now()) { return latest.get(boardId, objectId, cutoff)?.delete_revision; },
    clearObject(boardId, objectId) { clearObject.run(boardId, objectId); },
    clearBoard(boardId) {
      remains.board(boardId);
      clearBoard.run(boardId);
    },
    /** Un lot à la fois ; vrai s’il en reste sans doute. `forget` retire ce qui accompagnait les objets de ces tableaux dont la copie vient d’expirer. */
    prune(forget = () => {}) {
      const cutoff = now();
      // Ce qui attendait une grille coupée expire ici, comme ce qu’un pod d’une version précédente laisse derrière lui.
      if (cutoff - sweptAt >= sweepEvery) {
        if (remains.forgotten(cutoff)) transaction(() => remains.sweep(cutoff));
        sweptAt = cutoff;
      }
      if (!firstExpired.get(cutoff)) return false;
      return transaction(() => {
        let bytes = 0;
        let more = false;
        const boards = new Set();
        const rows = expired.all(cutoff, expiryBatchCount);
        for (const row of rows) {
          more ||= bytes + row.byte_count > maxItemBytes;
          if (more) break;
          remains.one(row.ordinal);
          removeOne.run(row.ordinal);
          bytes += row.byte_count;
          boards.add(row.board_id);
        }
        for (const boardId of boards) forget(boardId);
        return more || rows.length === expiryBatchCount;
      });
    },
  };
}
