import { eitherName } from './former-name.mjs';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { identifier, invalid, nameText, RequestError, requireRecord } from './validation.mjs';

const lifetimes = new Map([['1h', 60 * 60_000], ['24h', 24 * 60 * 60_000]]);
const maximumActiveGrants = 8;
const pageSize = 50;
const maximumPageBytes = 512 * 1024;
const tokenPattern = new RegExp(`^Bearer (${eitherName}_read_[a-zA-Z0-9_-]{43})$`, 'iu');
const cursorPattern = /^[a-zA-Z0-9_-]{1,250}\.[a-zA-Z0-9_-]{43}$/u;

export const boardReadGrantSchema = `
  CREATE TABLE IF NOT EXISTS board_read_grants (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    digest TEXT NOT NULL UNIQUE CHECK (length(digest) = 64),
    cursor_key TEXT NOT NULL CHECK (length(cursor_key) = 64),
    policy_guard TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
    feed_start_revision INTEGER CHECK (feed_start_revision >= 0)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_read_grants_by_board ON board_read_grants(board_id, expires_at);
  CREATE INDEX IF NOT EXISTS board_read_grants_by_owner ON board_read_grants(owner_id);
  CREATE TRIGGER IF NOT EXISTS revoke_board_read_grants_on_lifecycle
    AFTER UPDATE OF owner_id, archived ON boards
    WHEN NEW.owner_id <> OLD.owner_id OR NEW.archived <> OLD.archived
    BEGIN
      DELETE FROM board_read_grants WHERE board_id = NEW.id;
    END;
  CREATE TRIGGER IF NOT EXISTS revoke_suspended_account_board_read_grants
    AFTER UPDATE OF active ON scim_directory_users WHEN NEW.active = 0 AND OLD.active <> 0
    BEGIN
      DELETE FROM board_read_grants WHERE owner_id = NEW.user_id;
    END;
  CREATE TRIGGER IF NOT EXISTS revoke_moved_board_read_grants
    AFTER UPDATE OF organization_id, space_id ON organization_boards
    WHEN NEW.organization_id IS NOT OLD.organization_id OR NEW.space_id IS NOT OLD.space_id
    BEGIN
      DELETE FROM board_read_grants WHERE board_id = NEW.board_id;
    END;
`;

const boardMissing = () => new RequestError(404, 'board_not_found', 'Tableau introuvable.');
const grantUnavailable = () => new RequestError(401, 'read_grant_invalid', 'Jeton de lecture indisponible.');
const grantRestricted = () => new RequestError(403, 'board_read_grant_restricted', 'La classification du tableau bloque la délégation de lecture.');
const badCursor = () => invalid('Curseur de lecture du tableau invalide.');
const digestToken = token => createHash('sha256').update(token).digest('hex');

export function initializeBoardReadGrantChangeFeed(db, transaction) {
  const column = db.prepare("SELECT 1 FROM pragma_table_info('board_read_grants') WHERE name = 'feed_start_revision'");
  const trigger = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'trigger' AND name = 'capture_board_read_grant_revision'");
  if (column.get() && trigger.get()) return;
  transaction(() => {
    if (!column.get()) db.exec('ALTER TABLE board_read_grants ADD COLUMN feed_start_revision INTEGER CHECK (feed_start_revision >= 0)');
    // Old servers can still issue grants while a deployment is rolling forward or back.
    db.exec(`CREATE TRIGGER IF NOT EXISTS capture_board_read_grant_revision
      AFTER INSERT ON board_read_grants WHEN NEW.feed_start_revision IS NULL
      BEGIN
        UPDATE board_read_grants SET feed_start_revision = (SELECT revision FROM boards WHERE id = NEW.board_id)
          WHERE id = NEW.id;
      END;
      UPDATE board_read_grants SET feed_start_revision = (SELECT revision FROM boards WHERE id = board_read_grants.board_id)
        WHERE feed_start_revision IS NULL;`);
  });
}

export function delegatedBoardBearer(request) {
  const headers = request.headersDistinct.authorization;
  const token = headers?.length === 1 && tokenPattern.exec(headers[0])?.[1];
  if (!token) throw grantUnavailable();
  return digestToken(token);
}

export function boardReadGrantInput(value) {
  const input = requireRecord(value);
  if (Object.keys(input).length !== 2 || !lifetimes.has(input.lifetime)) throw invalid('Choisissez la durée du jeton de lecture.');
  return { label: nameText(input.label, 'Le nom du jeton', 80), duration: lifetimes.get(input.lifetime) };
}

export function boardReadPageQuery(params) {
  const values = params.getAll('cursor');
  if ([...params.keys()].some(name => name !== 'cursor')) throw invalid('Seul le paramètre « cursor » est accepté.');
  if (params.size !== values.length || values.length > 1 || (values.length === 1 && !cursorPattern.test(values[0]))) throw badCursor();
  return values[0] ?? null;
}

export function boardReadChangesQuery(params) {
  if (!params.size) return { after: null, cursor: null };
  if (params.size !== 1) throw invalid('Paramètres du flux de changements invalides.');
  const cursor = params.get('cursor');
  if (cursor !== null) {
    if (!cursorPattern.test(cursor)) throw badCursor();
    return { after: null, cursor };
  }
  const after = params.get('after');
  if (after === null || !/^(?:0|[1-9][0-9]{0,15})$/u.test(after) || !Number.isSafeInteger(Number(after))) {
    throw invalid('Révision de départ invalide.');
  }
  return { after: Number(after), cursor: null };
}

function signedCursor(key, payload) {
  return createHmac('sha256', Buffer.from(key, 'hex')).update(payload).digest();
}

function encodeCursor(key, values) {
  const payload = Buffer.from(JSON.stringify(values)).toString('base64url');
  return `${payload}.${signedCursor(key, payload).toString('base64url')}`;
}

function decodeCursor(key, cursor) {
  const [payload, signature] = cursor.split('.');
  const received = Buffer.from(signature, 'base64url');
  if (received.length !== 32 || !timingSafeEqual(received, signedCursor(key, payload))) throw badCursor();
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
}

function decodeItemCursor(key, cursor, revision) {
  if (cursor === null) return { watermark: revision, generation: null, id: null };
  const [watermark, generation, id] = decodeCursor(key, cursor);
  if (!Number.isSafeInteger(watermark) || watermark < 0 || watermark > revision
    || !Number.isSafeInteger(generation) || generation > watermark) throw badCursor();
  return { watermark, generation, id: identifier(id) };
}

function changeWindow(grant, { after, cursor }, revision) {
  const start = grant.feed_start_revision;
  if (!Number.isSafeInteger(start) || start < 0 || start > revision || (after !== null && after < start)) {
    throw new RequestError(409, 'board_change_feed_reset_required', 'Relisez l’état du tableau avant de reprendre le flux de changements.');
  }
  if (cursor === null) {
    if (after !== null && after > revision) throw invalid('Révision de départ inconnue.');
    return { afterRevision: after ?? start, throughRevision: revision };
  }
  const [kind, throughRevision, afterRevision] = decodeCursor(grant.cursor_key, cursor);
  if (kind !== 'changes' || !Number.isSafeInteger(afterRevision) || !Number.isSafeInteger(throughRevision)
    || afterRevision < start || afterRevision >= throughRevision || throughRevision > revision) throw badCursor();
  return { afterRevision, throughRevision };
}

function grantSummary(row) {
  return { id: row.id, label: row.label, createdAt: new Date(row.created_at).toISOString(), expiresAt: new Date(row.expires_at).toISOString() };
}

function boardSummary(board, { description, status }) {
  return { id: board.id, name: board.name, revision: board.revision,
    ...(description && { description }), ...(status && { status }) };
}

// The SQL projection avoids copying attachments, URLs, embedded data or opaque scene metadata.
const itemRows = `SELECT id, created_revision,
    json_extract(payload, '$.type') AS type,
    json_extract(payload, '$.x') AS x, json_extract(payload, '$.y') AS y,
    json_extract(payload, '$.w') AS w, json_extract(payload, '$.h') AS h,
    json_extract(payload, '$.rotation') AS rotation,
    CASE WHEN json_extract(payload, '$.type') IN ('sticky','text','frame','card','table','document','code','chart','rect','ellipse','line')
      THEN json_extract(payload, '$.text') END AS text,
    json_extract(payload, '$.cardDescription') AS description, json_extract(payload, '$.cardStatus') AS status,
    json_extract(payload, '$.cardPriority') AS priority, json_extract(payload, '$.cardEstimate') AS estimate,
    json_extract(payload, '$.cardStartDate') AS startDate, json_extract(payload, '$.cardDueDate') AS dueDate
  FROM board_objects WHERE board_id = :boardId AND deleted = 0`;

function itemSummary({ id, type, x, y, w, h, rotation, text, description, status, priority, estimate, startDate, dueDate }) {
  return { id, type, x, y, w, h, ...(rotation !== null && { rotation }), ...(text !== null && { text }),
    ...(type === 'card' && { description, status, priority, estimate, startDate, dueDate }) };
}

export function createBoardReadGrants(db, {
  access, requireBoard, requireCurrentSession, accountActive, policy, readDetails, transaction, recordBoardEvent, now = Date.now,
}) {
  const byDigest = db.prepare('SELECT * FROM board_read_grants WHERE digest = ? AND expires_at > ?');
  const byBoard = db.prepare(`SELECT id, label, created_at, expires_at FROM board_read_grants
    WHERE board_id = ? AND owner_id = ? AND policy_guard = ? AND expires_at > ? ORDER BY created_at DESC, id DESC`);
  const anyActive = db.prepare('SELECT 1 FROM board_read_grants WHERE board_id = ? AND expires_at > ? LIMIT 1');
  const removeInactive = db.prepare('DELETE FROM board_read_grants WHERE board_id = ? AND (expires_at <= ? OR policy_guard <> ?)');
  const insert = db.prepare(`INSERT INTO board_read_grants
    (id, board_id, owner_id, label, digest, cursor_key, policy_guard, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const revoke = db.prepare('DELETE FROM board_read_grants WHERE id = ? AND board_id = ? AND owner_id = ?');
  const firstItems = db.prepare(`${itemRows} AND created_revision <= :watermark ORDER BY created_revision, id LIMIT ${pageSize + 1}`);
  const laterItems = db.prepare(`${itemRows} AND created_revision <= :watermark AND (created_revision, id) > (:generation, :id)
    ORDER BY created_revision, id LIMIT ${pageSize + 1}`);
  // Bound the journal read by its primary key and project only the permitted identifiers.
  const readChanges = db.prepare(`SELECT revision, kind, object_id AS objectId FROM (SELECT revision, json_extract(payload, '$.kind') AS kind,
      CASE json_extract(payload, '$.kind')
        WHEN 'create' THEN json_extract(payload, '$.object.id')
        WHEN 'update' THEN json_extract(payload, '$.objectId')
        WHEN 'delete' THEN json_extract(payload, '$.objectId')
      END AS object_id
    FROM board_operations WHERE board_id = :boardId AND revision > :afterRevision AND revision <= :throughRevision
    ORDER BY revision LIMIT ${pageSize + 1}) members
    UNION ALL
    SELECT revision, kind, object_id AS objectId FROM (SELECT revision, json_extract(payload, '$.kind') AS kind, object_id
    FROM board_visitor_operations WHERE board_id = :boardId AND revision > :afterRevision AND revision <= :throughRevision
    ORDER BY revision LIMIT ${pageSize + 1}) visitors
    ORDER BY revision LIMIT ${pageSize + 1}`);
  const findItem = db.prepare(`${itemRows} AND id = :id`);

  function authorize(digest, boardId) {
    const grant = byDigest.get(digest, now());
    if (!grant || !accountActive(grant.owner_id)) throw grantUnavailable();
    if (boardId !== undefined && grant.board_id !== boardId) throw boardMissing();
    const board = access(grant.board_id, grant.owner_id);
    if (!board || board.role !== 'owner' || board.owner_id !== grant.owner_id) throw grantUnavailable();
    const current = policy(board);
    if (current.ssoRestricted) throw grantUnavailable();
    if (current.restricted) throw grantRestricted();
    if (current.guard !== grant.policy_guard) throw grantUnavailable();
    return { board, grant };
  }

  return {
    /** Le jeton encore valable que désigne cette empreinte, sur ce tableau : ses lectures se comptent avant de commencer. */
    counted(digest, boardId) {
      const grant = byDigest.get(digest, now());
      return grant && (boardId === undefined || grant.board_id === boardId) && accountActive(grant.owner_id) ? grant.id : null;
    },
    /** Vrai tant qu’un jeton déjà remis court encore : il lit aussi les étapes masquées du plan. */
    hasActive: boardId => Boolean(anyActive.get(boardId, now())),
    list(boardId, userId, principal) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, role => role === 'owner', principal);
        const current = policy(board);
        const grants = current.ssoRestricted || current.restricted ? [] : byBoard.all(boardId, userId, current.guard, now()).map(grantSummary);
        return { grants };
      }, 'DEFERRED');
    },
    issue(boardId, userId, sessionHash, { label, duration }, principal) {
      return transaction(() => {
        const time = now();
        requireCurrentSession(userId, sessionHash, time);
        const board = requireBoard(boardId, userId, role => role === 'owner', principal);
        const current = policy(board);
        if (current.ssoRestricted) throw new RequestError(403, 'board_read_grant_sso_restricted', 'La politique SSO du tableau bloque la délégation de lecture.');
        if (current.restricted) throw grantRestricted();
        removeInactive.run(boardId, time, current.guard);
        if (byBoard.all(boardId, userId, current.guard, time).length >= maximumActiveGrants) {
          throw new RequestError(409, 'read_grant_limit', 'Révoquez un jeton actif avant d’en créer un autre.');
        }
        const id = randomUUID();
        const token = `canevif_read_${randomBytes(32).toString('base64url')}`;
        const expiresAt = time + duration;
        insert.run(id, boardId, userId, label, digestToken(token), randomBytes(32).toString('hex'), current.guard, time, expiresAt);
        recordBoardEvent(boardId, 'board.read_grant.created', userId, { subjectId: id });
        return { grant: grantSummary({ id, label, created_at: time, expires_at: expiresAt }), token };
      });
    },
    revoke(boardId, userId, sessionHash, id, principal) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, now());
        requireBoard(boardId, userId, role => role === 'owner', principal);
        const revoked = revoke.run(id, boardId, userId).changes > 0;
        if (revoked) recordBoardEvent(boardId, 'board.read_grant.revoked', userId, { subjectId: id });
        return { revoked };
      });
    },
    boards(digest) {
      return transaction(() => {
        const { board } = authorize(digest);
        return { boards: [boardSummary(board, readDetails(board.id))] };
      }, 'DEFERRED');
    },
    board(digest, boardId) {
      return transaction(() => {
        const { board } = authorize(digest, boardId);
        return { board: boardSummary(board, readDetails(board.id)) };
      }, 'DEFERRED');
    },
    item(digest, boardId, id) {
      return transaction(() => {
        const { board } = authorize(digest, boardId);
        const row = findItem.get({ boardId, id });
        if (!row) throw new RequestError(404, 'object_not_found', 'Objet introuvable.');
        return { revision: board.revision, item: itemSummary(row) };
      }, 'DEFERRED');
    },
    items(digest, boardId, cursor) {
      return transaction(() => {
        const { board, grant } = authorize(digest, boardId);
        const { watermark, generation, id } = decodeItemCursor(grant.cursor_key, cursor, board.revision);
        const rows = generation === null ? firstItems.all({ boardId, watermark }) : laterItems.all({ boardId, watermark, generation, id });
        const items = [];
        let bytes = 2;
        for (const row of rows.slice(0, pageSize)) {
          const item = itemSummary(row);
          const cost = Buffer.byteLength(JSON.stringify(item)) + (items.length ? 1 : 0);
          if (items.length && bytes + cost > maximumPageBytes) break;
          bytes += cost;
          items.push(item);
        }
        const last = rows[items.length - 1];
        const nextCursor = items.length < rows.length ? encodeCursor(grant.cursor_key, [watermark, last.created_revision, last.id]) : null;
        return { revision: board.revision, items, nextCursor };
      }, 'DEFERRED');
    },
    changes(digest, boardId, query) {
      return transaction(() => {
        const { board, grant } = authorize(digest, boardId);
        const { afterRevision, throughRevision } = changeWindow(grant, query, board.revision);
        const rows = readChanges.all({ boardId, afterRevision, throughRevision });
        const page = rows.slice(0, pageSize);
        const changes = page.filter(row => row.objectId !== null).map(row =>
          ({ revision: row.revision, kind: row.kind, objectId: identifier(row.objectId) }));
        const nextCursor = rows.length > pageSize
          ? encodeCursor(grant.cursor_key, ['changes', throughRevision, page.at(-1).revision]) : null;
        return { afterRevision, throughRevision, changes, nextCursor };
      }, 'DEFERRED');
    },
  };
}
