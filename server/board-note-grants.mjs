import { eitherName } from './former-name.mjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { boardObjectInput, coordinate, invalid, nameText, RequestError, requireRecord } from './validation.mjs';

const hour = 60 * 60_000;
const maxGrants = 4;
const maxNotesPerGrant = 200;
const maxChangesPerGrant = 400;
const managedScope = 'manage-created';
const tagPattern = /^"[a-f0-9]{64}"$/u;
const tokenPattern = new RegExp(`^Bearer (${eitherName}_note_(?:manage_)?[a-zA-Z0-9_-]{43})$`, 'iu');
const requestPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu;
const digest = value => createHash('sha256').update(value).digest('hex');
const unavailable = () => new RequestError(401, 'note_grant_invalid', 'Jeton de création de post-it indisponible.');

export const boardNoteGrantSchema = `
  CREATE TABLE IF NOT EXISTS board_note_grants (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    digest TEXT NOT NULL UNIQUE CHECK (length(digest) = 64),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL CHECK (expires_at > created_at)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_note_grants_by_board ON board_note_grants(board_id, expires_at);
  CREATE INDEX IF NOT EXISTS board_note_grants_by_owner ON board_note_grants(owner_id);
  CREATE TABLE IF NOT EXISTS board_note_grant_receipts (
    grant_id TEXT NOT NULL REFERENCES board_note_grants(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL CHECK (length(request_id) = 36),
    request_digest TEXT NOT NULL CHECK (length(request_digest) = 64),
    object_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    PRIMARY KEY (grant_id, request_id)
  ) STRICT, WITHOUT ROWID;
  CREATE UNIQUE INDEX IF NOT EXISTS board_note_grant_created_object
    ON board_note_grant_receipts(grant_id, object_id);
  CREATE TABLE IF NOT EXISTS board_note_grant_management (
    grant_id TEXT PRIMARY KEY REFERENCES board_note_grants(id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_note_grant_changes (
    grant_id TEXT NOT NULL REFERENCES board_note_grants(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL CHECK (length(request_id) = 36),
    request_digest TEXT NOT NULL CHECK (length(request_digest) = 64),
    result TEXT NOT NULL CHECK (json_valid(result)),
    PRIMARY KEY (grant_id, request_id)
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS revoke_board_note_grants_on_lifecycle
    AFTER UPDATE OF owner_id, archived ON boards
    WHEN NEW.owner_id <> OLD.owner_id OR NEW.archived <> OLD.archived
    BEGIN
      DELETE FROM board_note_grants WHERE board_id = NEW.id;
    END;
  CREATE TRIGGER IF NOT EXISTS revoke_placed_board_note_grants
    AFTER INSERT ON organization_boards
    BEGIN
      DELETE FROM board_note_grants WHERE board_id = NEW.board_id;
    END;
  CREATE TRIGGER IF NOT EXISTS revoke_suspended_owner_board_note_grants
    AFTER UPDATE OF active ON scim_directory_users WHEN NEW.active = 0 AND OLD.active <> 0
    BEGIN
      DELETE FROM board_note_grants WHERE owner_id = NEW.user_id;
    END;
`;

export function boardNoteGrantInput(value) {
  const input = requireRecord(value);
  const manages = Object.hasOwn(input, 'scope');
  if (Object.keys(input).length !== (manages ? 3 : 2) || input.lifetime !== '1h' || (manages && input.scope !== managedScope)) {
    throw invalid('Choisissez une portée de post-it et une durée d’une heure.');
  }
  return { label: nameText(input.label, 'Le nom du jeton', 80), manages };
}

export function delegatedNoteBearer(request) {
  const authorization = request.headersDistinct.authorization;
  const token = authorization?.length === 1 && tokenPattern.exec(authorization[0])?.[1];
  if (!token) throw unavailable();
  return digest(token);
}

function noteRequestId(request) {
  const keys = request.headersDistinct['idempotency-key'];
  if (keys?.length !== 1 || !requestPattern.test(keys[0])) throw invalid('Indiquez un Idempotency-Key UUID v4.');
  return keys[0].toLowerCase();
}

function noteText(text) {
  if (typeof text !== 'string' || text.length > 2000 || !text.trim() || !text.isWellFormed()) {
    throw invalid('Le post-it doit contenir entre 1 et 2 000 caractères.');
  }
  return text;
}

export function delegatedNoteInput(request, value) {
  const requestId = noteRequestId(request);
  const input = requireRecord(value);
  if (Object.keys(input).length !== 3 || !['text', 'x', 'y'].every(key => Object.hasOwn(input, key))) {
    throw invalid('Indiquez le texte et les coordonnées x et y du post-it.');
  }
  return { requestId, text: noteText(input.text), x: coordinate(input.x), y: coordinate(input.y) };
}

export function delegatedNoteChange(request, value) {
  const requestId = noteRequestId(request);
  const matches = request.headersDistinct['if-match'];
  if (!matches) throw new RequestError(428, 'note_precondition_required', 'Indiquez la version du post-it dans If-Match.');
  if (matches.length !== 1 || !tagPattern.test(matches[0])) throw invalid('Version de post-it invalide.');
  const input = requireRecord(value);
  if (request.method === 'DELETE') {
    if (Object.keys(input).length) throw invalid('La suppression de post-it ne prend pas de corps.');
    return { requestId, expected: matches[0], kind: 'delete' };
  }
  if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'text')) throw invalid('Indiquez le nouveau texte du post-it.');
  return { requestId, expected: matches[0], kind: 'update', text: noteText(input.text) };
}

function grantSummary(row) {
  return { id: row.id, label: row.label, createdAt: new Date(row.created_at).toISOString(), expiresAt: new Date(row.expires_at).toISOString(),
    ...(row.manages && { scope: managedScope }) };
}

function versionTag({ payload, created_revision: generation }) {
  return '"' + digest(JSON.stringify([generation, payload])) + '"';
}

export function prepareActiveManagedNote(db, now = Date.now) {
  const active = db.prepare(`SELECT 1 FROM board_note_grants grant_row
    JOIN board_note_grant_management management ON management.grant_id = grant_row.id
    JOIN board_note_grant_receipts receipt ON receipt.grant_id = grant_row.id
    WHERE grant_row.board_id = ? AND grant_row.expires_at > ?
      AND receipt.object_id = ? AND receipt.revision = ? LIMIT 1`);
  return (boardId, objectId, generation) => Boolean(active.get(boardId, now(), objectId, generation));
}

export function createBoardNoteGrants(db, {
  access, requireBoard, requireCurrentSession, accountActive, privateRound, transaction, publishNote, changeNote, readObject, now = Date.now,
}) {
  const active = db.prepare('SELECT * FROM board_note_grants WHERE digest = ? AND expires_at > ?');
  const grants = db.prepare(`SELECT id, label, created_at, expires_at,
    EXISTS(SELECT 1 FROM board_note_grant_management WHERE grant_id = board_note_grants.id) AS manages FROM board_note_grants
    WHERE board_id = ? AND owner_id = ? AND expires_at > ? ORDER BY created_at DESC, id DESC`);
  const prune = db.prepare('DELETE FROM board_note_grants WHERE board_id = ? AND expires_at <= ?');
  const insert = db.prepare(`INSERT INTO board_note_grants (id, board_id, owner_id, label, digest, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const revoke = db.prepare('DELETE FROM board_note_grants WHERE id = ? AND board_id = ? AND owner_id = ?');
  const receiptByKey = db.prepare('SELECT request_digest, object_id, revision FROM board_note_grant_receipts WHERE grant_id = ? AND request_id = ?');
  const receiptCount = db.prepare('SELECT count(*) AS total FROM board_note_grant_receipts WHERE grant_id = ?');
  const recordReceipt = db.prepare('INSERT INTO board_note_grant_receipts VALUES (?, ?, ?, ?, ?)');
  const allowManagement = db.prepare('INSERT INTO board_note_grant_management VALUES (?)');
  const management = db.prepare('SELECT 1 FROM board_note_grant_management WHERE grant_id = ?');
  const createdObject = db.prepare('SELECT revision FROM board_note_grant_receipts WHERE grant_id = ? AND object_id = ?');
  const changeReceipt = db.prepare('SELECT request_digest, result FROM board_note_grant_changes WHERE grant_id = ? AND request_id = ?');
  const changeCount = db.prepare('SELECT count(*) AS total FROM board_note_grant_changes WHERE grant_id = ?');
  const recordChange = db.prepare('INSERT INTO board_note_grant_changes VALUES (?, ?, ?, ?)');

  function authorize(tokenDigest, boardId, manages = false) {
    const grant = active.get(tokenDigest, now());
    if (!grant || !accountActive(grant.owner_id)) throw unavailable();
    if (boardId !== grant.board_id) throw new RequestError(404, 'board_not_found', 'Tableau introuvable.');
    const board = access(boardId, grant.owner_id);
    if (!board || board.organization_id || board.role !== 'owner' || board.owner_id !== grant.owner_id) throw unavailable();
    if (manages && !management.get(grant.id)) {
      throw new RequestError(403, 'note_grant_scope', 'La portée de ce jeton autorise la création de post-it.');
    }
    return { board, grant };
  }

  function requirePublication(boardId) {
    if (privateRound(boardId)) {
      throw new RequestError(409, 'note_grant_private_round', 'La publication via API est suspendue pendant le tour privé.');
    }
  }

  function requireCreatedNote(boardId, objectId, grantId) {
    const creation = createdObject.get(grantId, objectId);
    const row = creation && readObject(boardId, objectId);
    const object = row && !row.deleted && row.created_revision === creation.revision ? JSON.parse(row.payload) : null;
    if (object?.type !== 'sticky') throw new RequestError(404, 'note_not_found', 'Post-it introuvable.');
    return { row, object, etag: versionTag(row) };
  }

  const changedRequest = () => new RequestError(409, 'note_grant_request_changed', 'Cette clé désigne une autre demande de post-it.');

  function requirePersonalOwner(boardId, userId, principal) {
    const board = requireBoard(boardId, userId, role => role === 'owner', principal);
    if (board.organization_id) throw new RequestError(403, 'note_grant_organization', 'Les jetons de post-it sont réservés aux tableaux personnels.');
    return board;
  }

  return {
    /** Le jeton encore valable que désigne cette empreinte, sur ce tableau : ses demandes se comptent avant de commencer. */
    counted(tokenDigest, boardId) {
      const grant = active.get(tokenDigest, now());
      return grant && grant.board_id === boardId && accountActive(grant.owner_id) ? grant.id : null;
    },
    list(boardId, ownerId, principal) {
      return transaction(() => {
        requirePersonalOwner(boardId, ownerId, principal);
        return { grants: grants.all(boardId, ownerId, now()).map(grantSummary) };
      }, 'DEFERRED');
    },
    issue(boardId, ownerId, sessionHash, { label, manages }, principal) {
      return transaction(() => {
        const time = now();
        requireCurrentSession(ownerId, sessionHash, time);
        requirePersonalOwner(boardId, ownerId, principal);
        prune.run(boardId, time);
        if (grants.all(boardId, ownerId, time).length >= maxGrants) {
          throw new RequestError(409, 'note_grant_limit', 'Révoquez un jeton actif avant d’en créer un autre.');
        }
        const id = randomUUID();
        const prefix = manages ? 'canevif_note_manage_' : 'canevif_note_';
        const token = prefix + randomBytes(32).toString('base64url');
        const expiresAt = time + hour;
        insert.run(id, boardId, ownerId, label, digest(token), time, expiresAt);
        if (manages) allowManagement.run(id);
        return { grant: grantSummary({ id, label, created_at: time, expires_at: expiresAt, manages }), token };
      });
    },
    revoke(boardId, ownerId, sessionHash, id, principal) {
      return transaction(() => {
        requireCurrentSession(ownerId, sessionHash, now());
        requirePersonalOwner(boardId, ownerId, principal);
        return { revoked: revoke.run(id, boardId, ownerId).changes > 0 };
      });
    },
    create(tokenDigest, boardId, { requestId, text, x, y }) {
      return transaction(() => {
        const { board, grant } = authorize(tokenDigest, boardId);
        if (changeReceipt.get(grant.id, requestId)) throw changedRequest();
        const requestDigest = digest(JSON.stringify([text, x, y]));
        const previous = receiptByKey.get(grant.id, requestId);
        if (previous) {
          if (previous.request_digest !== requestDigest) throw changedRequest();
          return { receipt: { objectId: previous.object_id, revision: previous.revision }, commits: [] };
        }
        requirePublication(boardId);
        if (receiptCount.get(grant.id).total >= maxNotesPerGrant) {
          throw new RequestError(409, 'note_grant_note_limit', 'Ce jeton a atteint sa limite de 200 post-it.');
        }
        const object = boardObjectInput({ id: randomUUID(), type: 'sticky', text, x, y, w: 160, h: 160, fill: '#ffe28a' });
        const commits = publishNote(board, grant.owner_id, object);
        const receipt = { objectId: object.id, revision: commits[0].revision };
        recordReceipt.run(grant.id, requestId, requestDigest, receipt.objectId, receipt.revision);
        return { receipt, commits };
      });
    },
    item(tokenDigest, boardId, objectId) {
      return transaction(() => {
        const { grant } = authorize(tokenDigest, boardId, true);
        const { object, etag } = requireCreatedNote(boardId, objectId, grant.id);
        const { text } = object;
        return { item: { objectId, text }, etag };
      }, 'DEFERRED');
    },
    change(tokenDigest, boardId, objectId, { requestId, expected, kind, text }) {
      return transaction(() => {
        const { board, grant } = authorize(tokenDigest, boardId, true);
        if (receiptByKey.get(grant.id, requestId)) throw changedRequest();
        const requestDigest = digest(JSON.stringify([objectId, expected, kind, text]));
        const previous = changeReceipt.get(grant.id, requestId);
        if (previous) {
          if (previous.request_digest !== requestDigest) throw changedRequest();
          return { ...JSON.parse(previous.result), commits: [] };
        }
        const { row, object, etag } = requireCreatedNote(boardId, objectId, grant.id);
        if (expected !== etag) throw new RequestError(412, 'note_version_changed', 'Le post-it a changé depuis sa lecture.');
        requirePublication(boardId);
        if (changeCount.get(grant.id).total >= maxChangesPerGrant) {
          throw new RequestError(409, 'note_grant_change_limit', 'Ce jeton a atteint sa limite de 400 modifications.');
        }
        const base = { id: randomUUID(), kind, objectId };
        const op = kind === 'delete' ? { ...base, expectedCreatedRevision: row.created_revision }
          : { ...base, patch: { text }, expectedText: object.text ?? null };
        const commits = changeNote(board, grant.owner_id, op);
        const receipt = { objectId, revision: commits[0].revision };
        const result = kind === 'delete' ? { receipt } : { receipt, etag: versionTag(readObject(boardId, objectId)) };
        recordChange.run(grant.id, requestId, requestDigest, JSON.stringify(result));
        return { ...result, commits };
      });
    },
  };
}
