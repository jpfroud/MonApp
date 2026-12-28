import { createHmac } from 'node:crypto';
import { archiveQuery, archiveRecoveryWindow, encodeArchiveCursor } from './board-archive.mjs';
import { signedBy } from './process-keys.mjs';
import { invalid, RequestError, requireRecord } from './validation.mjs';

export function boardUnderRetentionHold(boardId) {
  return `EXISTS (SELECT 1 FROM board_retention_holds h WHERE h.board_id = ${boardId} AND h.held_at IS NOT NULL)`;
}

// Database guards also apply to maintenance run by a previous binary after a rollback.
export const boardRetentionSchema = `
  CREATE TABLE IF NOT EXISTS board_retention_holds (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    held_at INTEGER CHECK (held_at >= 0),
    version INTEGER NOT NULL CHECK (version >= 1)
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS board_retention_archive_changed
  AFTER UPDATE OF archived ON boards WHEN NEW.archived <> OLD.archived AND (NEW.archived = 1 OR OLD.archived = 1)
  BEGIN
    INSERT INTO board_retention_holds (board_id, organization_id, held_at, version)
    SELECT board_id, organization_id, NULL, 1 FROM organization_boards WHERE board_id = NEW.id
    ON CONFLICT (board_id) DO UPDATE SET version = board_retention_holds.version + 1
    WHERE board_retention_holds.organization_id = excluded.organization_id;
  END;
  ${[
    ['boards', 'DELETE', 'OLD.id'],
    ['board_attachments', 'DELETE', 'OLD.board_id'],
    ['board_versions', 'DELETE', 'OLD.board_id'],
    ['board_auto_versions', 'DELETE', 'OLD.board_id'],
    ['board_attachments', 'UPDATE OF blob_id', 'OLD.board_id', ' AND OLD.blob_id IS NOT NULL AND NEW.blob_id IS NULL'],
  ].map(([table, action, id, condition = '']) => `
    CREATE TRIGGER IF NOT EXISTS retention_hold_${table}_${action === 'DELETE' ? 'delete' : 'blob'}
    BEFORE ${action} ON ${table} WHEN ${boardUnderRetentionHold(id)}${condition}
    BEGIN
      SELECT RAISE(ABORT, 'board_retention_hold');
    END;
  `).join('')}
`;

export function boardRetentionQuery(params) {
  for (const key of params.keys()) {
    if (!['cursor', 'limit'].includes(key) || params.getAll(key).length !== 1) {
      throw invalid('Pagination de la rétention invalide.');
    }
  }
  return archiveQuery(params);
}

export function boardRetentionHoldInput(body) {
  const input = requireRecord(body);
  if (Object.keys(input).length !== 2 || typeof input.held !== 'boolean'
    || !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0) {
    throw invalid('Indiquez le nouvel état du gel et la version attendue.');
  }
  return { held: input.held, expectedVersion: input.expectedVersion };
}

function boardSummary(row, time) {
  const { board_id, name, archive_date, held_at, version } = row;
  const recoveryDeadline = archive_date === null ? null : archive_date + archiveRecoveryWindow;
  return { id: board_id, name, archivedAt: archive_date === null ? null : new Date(archive_date).toISOString(),
    recoveryDeadline: recoveryDeadline === null ? null : new Date(recoveryDeadline).toISOString(),
    heldAt: held_at === null ? null : new Date(held_at).toISOString(), version,
    state: held_at !== null ? 'held' : recoveryDeadline === null ? 'active' : recoveryDeadline <= time ? 'expired' : 'recoverable' };
}

export function createBoardRetention(db, { transaction, requireAdministrator, requireOwner, isOwner, requireCurrentSession, audit, key, now = Date.now }) {
  const scope = `FROM organization_boards o JOIN boards b ON b.id = o.board_id
    LEFT JOIN board_archive_dates a ON a.board_id = b.id AND a.owner_id = b.owner_id AND b.archived = 1
    LEFT JOIN board_retention_holds h ON h.board_id = b.id AND h.organization_id = o.organization_id
    WHERE o.organization_id = ? AND b.archived IN (0, 1)
      AND (a.archived_at <= ? OR h.held_at IS NOT NULL)`;
  const order = 'ORDER BY archived_at DESC, board_id DESC LIMIT ?';
  const columns = `SELECT b.id AS board_id, b.name, o.space_id,
    a.archived_at AS archive_date, COALESCE(a.archived_at, h.held_at) AS archived_at,
    h.held_at, COALESCE(h.version, 0) AS version`;
  const newest = db.prepare(`${columns} ${scope} ${order}`);
  const older = db.prepare(`${columns} ${scope} AND (COALESCE(a.archived_at, h.held_at), b.id) < (?, ?) ${order}`);
  const board = db.prepare(`${columns} ${scope} AND b.id = ?`);
  const every = db.prepare(`SELECT b.id AS board_id ${scope}`);
  const sameInstant = db.prepare(`SELECT b.id AS board_id ${scope} AND COALESCE(a.archived_at, h.held_at) = ?`);
  const save = db.prepare(`INSERT INTO board_retention_holds (board_id, organization_id, held_at, version) VALUES (?, ?, ?, 1)
    ON CONFLICT (board_id) DO UPDATE SET held_at = excluded.held_at, version = board_retention_holds.version + 1
    WHERE board_retention_holds.organization_id = excluded.organization_id`);

  const opens = db.prepare('SELECT 1 FROM board_members WHERE board_id = ? AND user_id = ?');

  function authorize(organizationId, principal, requireRole) {
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
    requireRole(organizationId, principal.accountId, principal);
  }

  const closedTo = (boardId, principal) => !opens.get(boardId, principal.accountId);
  /** Ce qui tient lieu d’identifiant à un tableau fermé : propre à cette personne et à cet espace, reconnu par cette seule liste. */
  const reference = (organizationId, principal, boardId, signing = key) => createHmac('sha256', signing).update(JSON.stringify([organizationId, principal.accountId, boardId])).digest('hex').slice(0, 32);
  const shownId = (organizationId, principal, boardId) => closedTo(boardId, principal) ? reference(organizationId, principal, boardId) : boardId;
  /** Le tableau désigné, ou rien : l’identifiant d’un tableau fermé, appris ailleurs, ne confirme pas qu’il est ici. */
  function named(organizationId, principal, id, rows) {
    if (/^[0-9a-f]{32}$/u.test(id)) {
      const found = rows().find(({ board_id }) => signedBy(key, signing => reference(organizationId, principal, board_id, signing) === id));
      if (found && closedTo(found.board_id, principal)) return found.board_id;
    }
    return closedTo(id, principal) ? undefined : id;
  }
  /**
   * Où reprendre la liste. Seul un tableau de cet instant, que la liste a désigné, départage les autres ; sinon l’instant entier se relit.
   * Comparer un identifiant proposé par la page à celui d’un tableau fermé le ferait deviner signe après signe.
   */
  function resume(organizationId, principal, { archived_at: instant, board_id: id }, time) {
    const rows = sameInstant.all(organizationId, time, instant);
    const boardId = named(organizationId, principal, id, () => rows);
    return rows.some(({ board_id }) => board_id === boardId) ? [instant, boardId] : [instant + 1, ''];
  }
  /** Un administrateur ne lit pas le nom d’un tableau qu’il ne peut pas ouvrir ; le propriétaire de l’espace, si. */
  function visibleSummary(organizationId, principal, row, time) {
    const summary = { ...boardSummary(row, time), id: shownId(organizationId, principal, row.board_id) };
    return isOwner(organizationId, principal.accountId) || !closedTo(row.board_id, principal) ? summary : { ...summary, name: null };
  }

  return {
    list(organizationId, principal, { limit, cursor }) {
      return transaction(() => {
        authorize(organizationId, principal, requireAdministrator);
        const time = now();
        const rows = cursor === null ? newest.all(organizationId, time, limit + 1)
          : older.all(organizationId, time, ...resume(organizationId, principal, cursor, time), limit + 1);
        const page = rows.slice(0, limit);
        return { boards: page.map(row => visibleSummary(organizationId, principal, row, time)),
          nextCursor: rows.length > limit ? encodeArchiveCursor({ ...page.at(-1), board_id: shownId(organizationId, principal, page.at(-1).board_id) }) : null };
      }, 'DEFERRED');
    },
    setHold(organizationId, id, principal, { held, expectedVersion }) {
      // Conserver protège des données ; lever la conservation peut les laisser disparaître.
      const permitted = () => authorize(organizationId, principal, held ? requireAdministrator : requireOwner);
      // Reconnaître une référence relit les archives de l’espace : avant d’écrire, pour ne retenir personne.
      const boardId = transaction(() => { permitted(); return named(organizationId, principal, id, () => every.all(organizationId, now())); }, 'DEFERRED');
      return transaction(() => {
        permitted();
        const time = now();
        const current = boardId && closedTo(boardId, principal) === (boardId !== id) && board.get(organizationId, time, boardId);
        if (!current) throw new RequestError(404, 'board_not_found', 'Tableau introuvable.');
        if (current.version !== expectedVersion) {
          throw new RequestError(409, 'board_retention_changed', 'L’état du gel a changé. Actualisez la liste.');
        }
        if ((current.held_at !== null) === held) return { board: visibleSummary(organizationId, principal, current, time) };
        const heldAt = held ? time : null;
        if (save.run(boardId, organizationId, heldAt).changes !== 1) {
          throw new RequestError(409, 'board_retention_changed', 'L’état du gel a changé. Actualisez la liste.');
        }
        audit.record(organizationId, { actorId: principal.accountId, boardId, spaceId: current.space_id,
          type: held ? 'board.retention_hold.placed' : 'board.retention_hold.released', createdAt: new Date(time).toISOString() });
        return { board: visibleSummary(organizationId, principal, { ...current, held_at: heldAt, version: current.version + 1 }, time) };
      });
    },
  };
}
