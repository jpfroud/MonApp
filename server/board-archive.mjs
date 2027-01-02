import { identifier, invalid } from './validation.mjs';
import { organizationSsoOrganizationVisibility } from './organization-sso-gate.mjs';

export const archiveRecoveryWindow = 90 * 24 * 60 * 60 * 1000;
const defaultPageSize = 20;
const maxPageSize = 50;

export const boardArchiveSchema = `
  CREATE TABLE IF NOT EXISTS board_archive_dates (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES users(id),
    archived_at INTEGER NOT NULL CHECK (archived_at >= 0)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_archive_dates_by_owner
    ON board_archive_dates(owner_id, archived_at DESC, board_id DESC);
`;

/** Les tableaux archivés avant que leur date ne se garde. */
export const missingArchiveDates = `SELECT id, owner_id, CAST(round(unixepoch(updated_at, 'subsec') * 1000) AS INTEGER)
  FROM boards WHERE archived = 1 AND unixepoch(updated_at, 'subsec') >= 0
  AND NOT EXISTS (SELECT 1 FROM board_archive_dates d WHERE d.board_id = boards.id)`;

export function encodeArchiveCursor({ archived_at, board_id }) {
  return Buffer.from(JSON.stringify([archived_at, board_id])).toString('base64url');
}

const invalidPagination = () => invalid('Pagination des tableaux archivés invalide.');

export function archiveQuery(params) {
  const rawLimit = params.get('limit');
  const limit = rawLimit === null ? defaultPageSize : Number(rawLimit);
  if (rawLimit !== null && (!/^\d{1,2}$/.test(rawLimit) || limit < 1 || limit > maxPageSize)) throw invalidPagination();
  const room = params.has('room') && { spaceId: identifier(params.get('room')) };
  const rawCursor = params.get('cursor');
  if (rawCursor === null) return { limit, cursor: null, ...room };
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(rawCursor)) throw invalidPagination();
  try {
    const decoded = JSON.parse(Buffer.from(rawCursor, 'base64url').toString('utf8'));
    if (!Array.isArray(decoded) || decoded.length !== 2) throw invalidPagination();
    const [archivedAt, boardId] = decoded;
    if (!Number.isSafeInteger(archivedAt) || archivedAt < 0) throw invalidPagination();
    const cursor = { archived_at: archivedAt, board_id: identifier(boardId) };
    if (encodeArchiveCursor(cursor) !== rawCursor) throw invalidPagination();
    return { limit, cursor, ...room };
  } catch {
    throw invalidPagination();
  }
}

export function createBoardArchive(db, transaction, now, ssoVisibilityFor, returnSpace = () => null) {
  const visible = `FROM board_archive_dates a
    JOIN boards b ON b.id = a.board_id AND b.owner_id = a.owner_id AND b.archived = 1
    LEFT JOIN organization_boards o ON o.board_id = a.board_id
    WHERE a.owner_id = ? AND a.archived_at > ? AND a.archived_at <= ? AND (o.organization_id IS NULL OR EXISTS (
      SELECT 1 FROM organization_members m WHERE m.organization_id = o.organization_id AND m.user_id = a.owner_id
    ))`;
  const order = 'ORDER BY a.archived_at DESC, a.board_id DESC LIMIT ?';
  const preparePage = (predicate = '') => ({
    newest: db.prepare(`SELECT a.board_id, b.name, a.archived_at ${visible}${predicate} ${order}`),
    older: db.prepare(`SELECT a.board_id, b.name, a.archived_at ${visible}${predicate} AND (a.archived_at, a.board_id) < (?, ?) ${order}`),
  });
  const inRoom = ' AND o.space_id = ?';
  const unscopedPage = { all: preparePage(), room: preparePage(inRoom) };
  const visibility = ` AND ${organizationSsoOrganizationVisibility('o.organization_id', '?')}`;
  const ssoPage = ssoVisibilityFor ? { all: preparePage(visibility), room: preparePage(visibility + inRoom) } : null;
  const recoverable = db.prepare(`SELECT a.board_id, b.name, a.archived_at, o.organization_id ${visible} AND a.board_id = ?`);
  const insert = db.prepare('INSERT INTO board_archive_dates (board_id, owner_id, archived_at) VALUES (?, ?, ?)');
  const remove = db.prepare('DELETE FROM board_archive_dates WHERE board_id = ?');

  return {
    /** `spaceId` : seulement les tableaux archivés depuis ce salon. */
    list(userId, { limit, cursor, spaceId }, principal) {
      return transaction(() => {
        const time = now();
        const cutoff = time - archiveRecoveryWindow;
        const scope = ssoVisibilityFor?.(userId, principal);
        const queries = (scope == null ? unscopedPage : ssoPage)[spaceId ? 'room' : 'all'];
        const parameters = [userId, cutoff, time, ...(scope == null ? [] : [scope]), ...(spaceId ? [spaceId] : [])];
        const rows = cursor === null ? queries.newest.all(...parameters, limit + 1)
          : queries.older.all(...parameters, cursor.archived_at, cursor.board_id, limit + 1);
        const page = rows.slice(0, limit);
        return {
          boards: page.map(({ board_id, name, archived_at }) => {
            const space = returnSpace(board_id, userId);
            return { id: board_id, name, archivedAt: new Date(archived_at).toISOString(), ...(space && { space }) };
          }),
          nextCursor: rows.length > limit ? encodeArchiveCursor(page.at(-1)) : null,
        };
      }, 'DEFERRED');
    },
    mark(boardId, ownerId, time) { insert.run(boardId, ownerId, time); },
    find(boardId, ownerId, time) { return recoverable.get(ownerId, time - archiveRecoveryWindow, time, boardId); },
    unmark(boardId) { remove.run(boardId); },
  };
}
