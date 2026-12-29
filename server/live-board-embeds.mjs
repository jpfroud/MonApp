import { publishedTable } from './table-extras.mjs';
import { sealedName } from './former-name.mjs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { drawingLookFields } from './drawing-looks.mjs';
import { shownFrame } from './frame-appearance.mjs';
import { boardObjectInput, invalid, RequestError, requireRecord } from './validation.mjs';
import { embedParentOrigin, versionEmbedId } from './version-embeds.mjs';
import { concealCovered } from './outline-covered-view.mjs';

const dayMs = 86_400_000;
const leaseLimitMs = 8_000;
const maximumRows = 2_000;
const maximumObjectBytes = 128 * 1024;
const maximumBytes = 2 * 1024 * 1024;
const maximumInspectedBytes = 4 * 1024 * 1024;
const timestamp = "CAST(round(unixepoch('subsec') * 1000) AS INTEGER)";
const domain = `${sealedName}-live-board-embed\0`;
const digestFormat = /^[0-9a-f]{64}$/u;
const tokenFormat = /^[A-Za-z0-9_-]{43}$/u;
const publiclyRenderable = new Set(['frame', 'sticky', 'text', 'rect', 'ellipse', 'line', 'arrow', 'connector', 'pen', 'table']);
const renderFields = ['id', 'type', 'x', 'y', 'w', 'h', 'text', 'color', 'fill', 'stroke', 'shape', 'strokeWidth',
  'lineRoute', 'lineAnchors', 'linePattern', 'lineStartArrow', 'lineEndArrow', 'labelPosition', 'opacity', 'fontSize', 'textColor',
  'fontWeight', 'fontStyle', 'textAlign', 'rotation', 'rotationActive', 'turned', 'layer', 'points', 'frameTitleHidden', ...drawingLookFields];

export const liveBoardEmbedSchema = `
  CREATE TABLE IF NOT EXISTS board_live_embeds (
    id TEXT PRIMARY KEY CHECK (length(id) = 36),
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES users(id),
    parent_origin TEXT NOT NULL CHECK (length(parent_origin) BETWEEN 9 AND 256),
    days INTEGER NOT NULL CHECK (days IN (1, 7)),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL CHECK (expires_at = created_at + days * ${dayMs}),
    digest TEXT CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
    retired_at INTEGER,
    reason TEXT CHECK (reason IN ('revoked', 'expired', 'board_changed', 'owner_access', 'organization', 'owner_suspended')),
    CHECK ((retired_at IS NULL) = (digest IS NOT NULL) AND (retired_at IS NULL) = (reason IS NULL))
  ) STRICT, WITHOUT ROWID;
  CREATE UNIQUE INDEX IF NOT EXISTS board_live_embeds_current ON board_live_embeds(board_id) WHERE retired_at IS NULL;
  CREATE INDEX IF NOT EXISTS board_live_embeds_expiry ON board_live_embeds(expires_at, id) WHERE retired_at IS NULL;
  CREATE INDEX IF NOT EXISTS board_live_embeds_owner ON board_live_embeds(owner_id) WHERE retired_at IS NULL;
  CREATE INDEX IF NOT EXISTS board_live_embeds_board ON board_live_embeds(board_id);
  CREATE VIEW IF NOT EXISTS board_live_embed_audit AS
    SELECT board_id, id AS publication_id, owner_id AS actor_id, 'published' AS event, created_at AS occurred_at FROM board_live_embeds
    UNION ALL
    SELECT board_id, id, CASE WHEN reason = 'revoked' THEN owner_id END, reason, retired_at
    FROM board_live_embeds WHERE retired_at IS NOT NULL;
  CREATE TRIGGER IF NOT EXISTS board_live_embeds_board_changed AFTER UPDATE OF archived, owner_id ON boards
  WHEN (OLD.archived = 0 AND NEW.archived <> 0) OR OLD.owner_id <> NEW.owner_id BEGIN
    UPDATE board_live_embeds SET digest = NULL, retired_at = ${timestamp}, reason = 'board_changed'
    WHERE board_id = NEW.id AND retired_at IS NULL;
  END;
  CREATE TRIGGER IF NOT EXISTS board_live_embeds_owner_role AFTER UPDATE OF role ON board_members
  WHEN OLD.role = 'owner' AND NEW.role <> 'owner' BEGIN
    UPDATE board_live_embeds SET digest = NULL, retired_at = ${timestamp}, reason = 'owner_access'
    WHERE board_id = OLD.board_id AND owner_id = OLD.user_id AND retired_at IS NULL;
  END;
  CREATE TRIGGER IF NOT EXISTS board_live_embeds_owner_removed AFTER DELETE ON board_members
  WHEN OLD.role = 'owner' BEGIN
    UPDATE board_live_embeds SET digest = NULL, retired_at = ${timestamp}, reason = 'owner_access'
    WHERE board_id = OLD.board_id AND owner_id = OLD.user_id AND retired_at IS NULL;
  END;
  CREATE TRIGGER IF NOT EXISTS board_live_embeds_organization AFTER INSERT ON organization_boards BEGIN
    UPDATE board_live_embeds SET digest = NULL, retired_at = ${timestamp}, reason = 'organization'
    WHERE board_id = NEW.board_id AND retired_at IS NULL;
  END;
  CREATE TRIGGER IF NOT EXISTS board_live_embeds_owner_suspended AFTER UPDATE OF active ON scim_directory_users
  WHEN OLD.active = 1 AND NEW.active = 0 BEGIN
    UPDATE board_live_embeds SET digest = NULL, retired_at = ${timestamp}, reason = 'owner_suspended'
    WHERE owner_id = NEW.user_id AND retired_at IS NULL;
  END;
`;

export function liveBoardEmbedOrigin(env, secureCookies) {
  if (env.CANEVIF_LIVE_BOARD_EMBEDS !== '1') return null;
  const origin = embedParentOrigin(env.CANEVIF_PUBLIC_ORIGIN);
  if (!secureCookies || !origin) throw new Error('CANEVIF_LIVE_BOARD_EMBEDS demande CANEVIF_PUBLIC_ORIGIN en https:// et CANEVIF_SECURE_COOKIES=1.');
  return origin;
}

function publicationInput(input, appOrigin) {
  const { id, parentOrigin, days, digest } = requireRecord(input);
  const parent = embedParentOrigin(parentOrigin);
  if (Object.keys(input).length !== 4 || !parent || parent === appOrigin || (days !== 1 && days !== 7)
    || typeof digest !== 'string' || !digestFormat.test(digest)) throw invalid('Paramètres de publication en direct invalides.');
  return { id: versionEmbedId(id), parentOrigin: parent, days, digest };
}

const unavailable = () => new RequestError(404, 'live_board_embed_unavailable', 'Cette publication intégrée est indisponible.');
const projectionLimit = () => new RequestError(409, 'live_board_embed_projection_limit', 'Réduisez la taille du tableau avant de le publier en direct.');
const iso = time => new Date(time).toISOString();

function summary(row) {
  return { id: row.id, name: row.name, parentOrigin: row.parent_origin, days: row.days,
    createdAt: iso(row.created_at), expiresAt: iso(row.expires_at) };
}

// Ce qu’il faut d’un objet trop lourd pour savoir ce qu’il cache. Une seule lecture par objet : le reste de son contenu ne sort pas.
const placeFields = ['id', 'type', 'x', 'y', 'w', 'h', 'rotation', 'rotationActive', 'turned', 'shape', 'frameParentId', 'fromId', 'toId', 'gridArea', 'fontSize', 'frameTitleHidden'];
const placed = ({ place }) => Object.fromEntries(JSON.parse(place).map((value, index) => [placeFields[index], value]));

function publicObjects(rows) {
  const candidates = new Map();
  const scene = [];
  let bytes = 0;
  let counted = 0;
  for (const { payload } of rows) {
    if (++counted > maximumRows) throw projectionLimit();
    if (payload === null) continue;
    bytes += Buffer.byteLength(payload);
    if (bytes > maximumInspectedBytes) throw projectionLimit();
    const source = JSON.parse(payload);
    scene.push(source);
    if (!publiclyRenderable.has(source?.type) || source.cardDependency) continue;
    const shown = shownFrame(source);
    const fields = Object.fromEntries(renderFields.filter(key => Object.hasOwn(shown, key)).map(key => [key, shown[key]]));
    if (fields.frameTitleHidden) delete fields.text;
    const { frameParentId, fromId, toId, mindMapParentId } = source;
    candidates.set(source.id, { fields, frameParentId, fromId, toId, mindMapParentId, branchLabel: source.mindMapBranchLabel });
  }
  const objects = [...candidates.values()].map(({ fields, frameParentId, fromId, toId, mindMapParentId, branchLabel }) => {
    if (candidates.get(frameParentId)?.fields.type === 'frame') fields.frameParentId = frameParentId;
    if (candidates.has(fromId)) fields.fromId = fromId;
    if (candidates.has(toId)) fields.toId = toId;
    if (candidates.has(mindMapParentId)) {
      fields.mindMapParentId = mindMapParentId;
      if (branchLabel) fields.mindMapBranchLabel = branchLabel;
    }
    return boardObjectInput(publishedTable(fields));
  });
  return { objects, scene };
}

export function createLiveBoardEmbeds(db, { transaction, requireOwner, requireCurrentSession, readBackground, readOutlineCovers = () => [], appOrigin = null, now = Date.now }) {
  const personal = `b.archived = 0
    AND NOT EXISTS (SELECT 1 FROM organization_boards o WHERE o.board_id = b.id)
    AND NOT EXISTS (SELECT 1 FROM board_classifications c WHERE c.board_id = b.id)
    AND NOT EXISTS (SELECT 1 FROM board_automatic_classifications c WHERE c.board_id = b.id)`;
  const eligibleBoard = db.prepare(`SELECT 1 FROM boards b WHERE b.id = ? AND ${personal}`);
  const metadata = `SELECT e.*, b.name, b.revision FROM board_live_embeds e JOIN boards b ON b.id = e.board_id`;
  const byId = db.prepare(`${metadata} WHERE e.id = ?`);
  const current = db.prepare(`${metadata} WHERE e.board_id = ? AND e.retired_at IS NULL AND e.expires_at > ?`);
  const active = db.prepare(`${metadata}
    JOIN board_members m ON m.board_id = b.id AND m.user_id = e.owner_id AND m.role = 'owner'
    WHERE e.id = ? AND e.retired_at IS NULL AND e.expires_at > ? AND b.owner_id = e.owner_id AND ${personal}
      AND NOT EXISTS (SELECT 1 FROM scim_directory_users s WHERE s.user_id = e.owner_id AND s.active = 0)`);
  const objectRows = db.prepare(`SELECT CASE WHEN length(CAST(payload AS BLOB)) <= ? THEN payload END AS payload
    FROM board_objects WHERE board_id = ? AND deleted = 0 ORDER BY created_revision, id LIMIT ?`);
  const heavyPlaces = db.prepare(`SELECT json_extract(payload, ${placeFields.map(field => `'$.${field}'`).join(', ')}) AS place
    FROM board_objects WHERE board_id = ? AND deleted = 0 AND length(CAST(payload AS BLOB)) > ?`);
  const insert = db.prepare(`INSERT INTO board_live_embeds (id, board_id, owner_id, parent_origin, days, created_at, expires_at, digest)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const remove = db.prepare(`UPDATE board_live_embeds SET digest = NULL, retired_at = ?, reason = 'revoked'
    WHERE board_id = ? AND id = ? AND retired_at IS NULL`);
  const expireBoard = db.prepare(`UPDATE board_live_embeds SET digest = NULL, retired_at = expires_at, reason = 'expired'
    WHERE board_id = ? AND retired_at IS NULL AND expires_at <= ?`);
  const expireBatch = db.prepare(`UPDATE board_live_embeds SET digest = NULL, retired_at = expires_at, reason = 'expired' WHERE id IN (
    SELECT id FROM board_live_embeds WHERE retired_at IS NULL AND expires_at <= ? ORDER BY expires_at, id LIMIT 64)`);

  function eligible(boardId) { return Boolean(appOrigin && eligibleBoard.get(boardId)); }

  function authorizeOwner(boardId, userId, sessionHash) {
    requireCurrentSession(userId, sessionHash, Date.now());
    const board = requireOwner(boardId, userId);
    if (board.owner_id !== userId || !eligible(boardId)) throw unavailable();
    return board;
  }

  function publicPublication(id) {
    if (!appOrigin) throw unavailable();
    try { versionEmbedId(id); } catch { throw unavailable(); }
    const row = active.get(id, now());
    const parentOrigin = embedParentOrigin(row?.parent_origin);
    if (!row || !parentOrigin || parentOrigin === appOrigin) throw unavailable();
    return { row, parentOrigin };
  }

  function payload(boardId, name, expiresAt) {
    const { objects: source, scene } = publicObjects(objectRows.iterate(maximumObjectBytes, boardId, maximumRows + 1));
    const covers = readOutlineCovers(boardId);
    if (covers.length) scene.push(...heavyPlaces.all(boardId, maximumObjectBytes).map(placed));
    const { objects, hidden, names } = concealCovered(source, covers, scene);
    const body = JSON.stringify({ title: name, objects,
      frameIds: source.filter(object => object.type === 'frame' && !object.frameParentId).flatMap(({ id }) => hidden.has(id) ? names.get(id) ?? [] : id),
      background: readBackground(boardId), expiresAt: iso(expiresAt) });
    if (Buffer.byteLength(body) > maximumBytes) throw projectionLimit();
    return body;
  }

  function found(id, token) {
    if (typeof token !== 'string' || !tokenFormat.test(token)
      || Buffer.from(token, 'base64url').toString('base64url') !== token) throw unavailable();
    const { row } = publicPublication(id);
    const presented = createHash('sha256').update(domain).update(token).digest();
    if (!timingSafeEqual(Buffer.from(row.digest, 'hex'), presented)) throw unavailable();
    return { row, stamp: JSON.stringify([row.revision, row.name, readBackground(row.board_id)]), veil: JSON.stringify(readOutlineCovers(row.board_id)) };
  }
  function authorized(id, token) {
    const { row, stamp, veil } = found(id, token);
    const leaseMs = Math.floor(Math.min(leaseLimitMs, row.expires_at - now()));
    if (leaseMs < 1) throw unavailable();
    return { stamp, veil, leaseMs };
  }

  return {
    eligible,
    current(boardId, userId, sessionHash) {
      return transaction(() => {
        authorizeOwner(boardId, userId, sessionHash);
        const row = current.get(boardId, now());
        return { embed: row ? summary(row) : null };
      }, 'DEFERRED');
    },
    publish(boardId, userId, sessionHash, input) {
      return transaction(() => {
        const board = authorizeOwner(boardId, userId, sessionHash);
        const { id, parentOrigin, days, digest } = publicationInput(input, appOrigin);
        const time = now();
        const previous = byId.get(id);
        if (previous) {
          if (previous.board_id !== boardId || previous.owner_id !== userId || previous.retired_at !== null || previous.expires_at <= time) throw unavailable();
          if (previous.parent_origin !== parentOrigin || previous.days !== days || previous.digest !== digest) {
            throw new RequestError(409, 'live_board_embed_request_changed', 'Cet identifiant désigne une autre publication.');
          }
          return { embed: summary(previous), created: false };
        }
        if (current.get(boardId, time)) throw new RequestError(409, 'live_board_embed_exists', 'Retirez la publication active avant d’en créer une autre.');
        const expiresAt = time + days * dayMs;
        payload(boardId, board.name, expiresAt);
        expireBoard.run(boardId, time);
        insert.run(id, boardId, userId, parentOrigin, days, time, expiresAt, digest);
        return { embed: summary({ id, name: board.name, parent_origin: parentOrigin, days, created_at: time, expires_at: expiresAt }), created: true };
      });
    },
    revoke(boardId, userId, sessionHash, id) {
      return transaction(() => {
        authorizeOwner(boardId, userId, sessionHash);
        const time = now();
        expireBoard.run(boardId, time);
        const removed = remove.run(time, boardId, versionEmbedId(id)).changes > 0;
        const row = current.get(boardId, time);
        return { embed: row ? summary(row) : null, removed };
      });
    },
    frame(id) {
      return transaction(() => ({ parentOrigin: publicPublication(id).parentOrigin }), 'DEFERRED');
    },
    /** Le droit de lire, et ce dont dépend la réponse : révision, nom et fond d’un côté, étapes masquées de l’autre. Voir embed-answers.mjs. */
    authorize(id, token) {
      return transaction(() => authorized(id, token), 'DEFERRED');
    },
    /** La réponse entière, avec ce dont elle dépend au même instant. */
    read(id, token) {
      return transaction(() => {
        const { row, stamp, veil } = found(id, token);
        let body;
        try { body = Buffer.from(payload(row.board_id, row.name, row.expires_at)); }
        catch (error) {
          if (error instanceof RequestError || error instanceof SyntaxError) throw unavailable();
          throw error;
        }
        return { body, etag: '"' + createHash('sha256').update(id).update(body).digest('hex') + '"', stamp, veil };
      }, 'DEFERRED');
    },
    pruneExpired() { return expireBatch.run(now()).changes; },
  };
}
