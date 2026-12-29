import { sealedName } from './former-name.mjs';
import { boardWord } from './board-words.mjs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { detachVideoAttachment, identifier, invalid, RequestError, requireRecord, stripCardAssignee } from './validation.mjs';
import { projectVersionEmbedFrame } from './version-embed-scene.mjs';
import { carriedTagColors } from './board-tag-rules.mjs';

const dayMs = 86_400_000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const tokenFormat = /^[A-Za-z0-9_-]{43}$/u;
const digestFormat = /^[0-9a-f]{64}$/u;
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const inlineImage = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/=]+$/iu;
const timestamp = "CAST(round(unixepoch('subsec') * 1000) AS INTEGER)";

export const versionEmbedSchema = `
  CREATE UNIQUE INDEX IF NOT EXISTS board_versions_by_board_and_id ON board_versions(board_id, id);
  CREATE TABLE IF NOT EXISTS board_version_embeds (
    id TEXT PRIMARY KEY CHECK (length(id) = 36),
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES users(id),
    version_id TEXT NOT NULL,
    parent_origin TEXT NOT NULL CHECK (length(parent_origin) BETWEEN 9 AND 256),
    days INTEGER NOT NULL CHECK (days IN (1, 7)),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL CHECK (expires_at = created_at + days * ${dayMs}),
    digest TEXT CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
    retired_at INTEGER,
    reason TEXT CHECK (reason IN ('revoked', 'expired', 'board_changed', 'owner_access', 'organization', 'owner_suspended')),
    CHECK ((retired_at IS NULL) = (digest IS NOT NULL) AND (retired_at IS NULL) = (reason IS NULL)),
    FOREIGN KEY (board_id, version_id) REFERENCES board_versions(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_version_embed_scopes (
    embed_id TEXT PRIMARY KEY REFERENCES board_version_embeds(id) ON DELETE CASCADE,
    frame_id TEXT NOT NULL CHECK (length(frame_id) BETWEEN 1 AND 128)
  ) STRICT, WITHOUT ROWID;
  CREATE UNIQUE INDEX IF NOT EXISTS board_version_embeds_current ON board_version_embeds(board_id) WHERE retired_at IS NULL;
  CREATE INDEX IF NOT EXISTS board_version_embeds_expiry ON board_version_embeds(expires_at, id) WHERE retired_at IS NULL;
  CREATE INDEX IF NOT EXISTS board_version_embeds_owner ON board_version_embeds(owner_id) WHERE retired_at IS NULL;
  CREATE INDEX IF NOT EXISTS board_version_embeds_version ON board_version_embeds(board_id, version_id);
  CREATE VIEW IF NOT EXISTS board_version_embed_audit AS
    SELECT board_id, id AS publication_id, owner_id AS actor_id, 'published' AS event, created_at AS occurred_at FROM board_version_embeds
    UNION ALL
    SELECT board_id, id, CASE WHEN reason = 'revoked' THEN owner_id END, reason, retired_at
    FROM board_version_embeds WHERE retired_at IS NOT NULL;
  CREATE TRIGGER IF NOT EXISTS board_version_embeds_board_changed AFTER UPDATE OF archived, owner_id ON boards
  WHEN (OLD.archived = 0 AND NEW.archived <> 0) OR OLD.owner_id <> NEW.owner_id BEGIN
    UPDATE board_version_embeds SET digest = NULL, retired_at = ${timestamp}, reason = 'board_changed'
    WHERE board_id = NEW.id AND retired_at IS NULL;
  END;
  CREATE TRIGGER IF NOT EXISTS board_version_embeds_owner_role AFTER UPDATE OF role ON board_members
  WHEN OLD.role = 'owner' AND NEW.role <> 'owner' BEGIN
    UPDATE board_version_embeds SET digest = NULL, retired_at = ${timestamp}, reason = 'owner_access'
    WHERE board_id = OLD.board_id AND owner_id = OLD.user_id AND retired_at IS NULL;
  END;
  CREATE TRIGGER IF NOT EXISTS board_version_embeds_owner_removed AFTER DELETE ON board_members
  WHEN OLD.role = 'owner' BEGIN
    UPDATE board_version_embeds SET digest = NULL, retired_at = ${timestamp}, reason = 'owner_access'
    WHERE board_id = OLD.board_id AND owner_id = OLD.user_id AND retired_at IS NULL;
  END;
  CREATE TRIGGER IF NOT EXISTS board_version_embeds_organization AFTER INSERT ON organization_boards BEGIN
    UPDATE board_version_embeds SET digest = NULL, retired_at = ${timestamp}, reason = 'organization'
    WHERE board_id = NEW.board_id AND retired_at IS NULL;
  END;
  CREATE TRIGGER IF NOT EXISTS board_version_embeds_owner_suspended AFTER UPDATE OF active ON scim_directory_users
  WHEN OLD.active = 1 AND NEW.active = 0 BEGIN
    UPDATE board_version_embeds SET digest = NULL, retired_at = ${timestamp}, reason = 'owner_suspended'
    WHERE owner_id = NEW.user_id AND retired_at IS NULL;
  END;
`;

function httpsOrigin(value) {
  if (typeof value !== 'string' || value.length > 256) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || (value !== url.origin && value !== `${url.origin}/`)
      || !url.hostname.split('.').every(label => dnsLabel.test(label))) return null;
    if (/^(?:\d+\.){3}\d+$/u.test(url.hostname) && url.hostname !== '127.0.0.1') return null;
    return url.origin;
  } catch { return null; }
}

export { httpsOrigin as embedParentOrigin };

export function versionEmbedOrigin(env, secureCookies) {
  if (env.CANEVIF_VERSION_EMBEDS !== '1') return null;
  const origin = httpsOrigin(env.CANEVIF_PUBLIC_ORIGIN);
  if (!secureCookies || !origin) throw new Error('CANEVIF_VERSION_EMBEDS demande CANEVIF_PUBLIC_ORIGIN en https://, avec un nom plutôt qu’une adresse IP, et CANEVIF_SECURE_COOKIES=1.');
  return origin;
}

export function versionEmbedId(value) {
  if (typeof value !== 'string' || !uuid.test(value)) throw invalid('Identifiant de publication invalide.');
  return value;
}

export function versionEmbedInput(input, appOrigin) {
  const { id, versionId, parentOrigin, days, digest, frameId } = requireRecord(input);
  const scoped = Object.hasOwn(input, 'frameId');
  const parent = httpsOrigin(parentOrigin);
  if (Object.keys(input).length !== (scoped ? 6 : 5) || !parent || parent === appOrigin || (days !== 1 && days !== 7)
    || typeof digest !== 'string' || !digestFormat.test(digest)) throw invalid('Paramètres de publication intégrée invalides.');
  return { id: versionEmbedId(id), versionId: versionEmbedId(versionId), parentOrigin: parent, days, digest,
    ...(scoped && { frameId: identifier(frameId) }) };
}

function validToken(token) {
  return typeof token === 'string' && tokenFormat.test(token) && Buffer.from(token, 'base64url').toString('base64url') === token;
}

export function versionEmbedBearer(request) {
  const headers = request.headersDistinct.authorization;
  if (headers?.length !== 1 || !headers[0].startsWith('Bearer ')) return null;
  const token = headers[0].slice(7);
  return validToken(token) ? token : null;
}

function tokenDigest(token) {
  return createHash('sha256').update(`${sealedName}-version-embed\0`).update(token).digest();
}

function digestForScope(digest, frameId) {
  // The historical server can only derive the whole-board digest from the token.
  // It must never accept a frame token and serve the entire snapshot after rollback.
  return frameId ? createHash('sha256').update(`${sealedName}-version-embed-frame\0`).update(frameId).update('\0').update(digest).digest() : digest;
}

function portableObject(source) {
  const { linkUrl, url, ...object } = detachVideoAttachment(stripCardAssignee(source));
  if (object.type === 'image' && typeof url === 'string' && inlineImage.test(url)) object.url = url;
  return object;
}

const unavailable = () => new RequestError(404, 'version_embed_unavailable', 'Cette publication intégrée est indisponible.');
const iso = time => new Date(time).toISOString();

function summary(row) {
  return { id: row.id, versionId: row.version_id, name: row.name, parentOrigin: row.parent_origin, days: row.days,
    createdAt: iso(row.created_at), expiresAt: iso(row.expires_at), ...(row.frame_id && { frameId: row.frame_id }) };
}

export function createVersionEmbeds(db, { transaction, requireOwner, readTags = () => [], appOrigin = null, now = Date.now }) {
  const personal = 'b.archived = 0 AND NOT EXISTS (SELECT 1 FROM organization_boards o WHERE o.board_id = b.id)';
  const metadata = `SELECT e.*, v.name, s.frame_id FROM board_version_embeds e
    JOIN board_versions v ON v.id = e.version_id AND v.board_id = e.board_id
    LEFT JOIN board_version_embed_scopes s ON s.embed_id = e.id`;
  const eligibleBoard = db.prepare(`SELECT 1 FROM boards b WHERE b.id = ? AND ${personal}`);
  const byId = db.prepare(`${metadata} WHERE e.id = ?`);
  const current = db.prepare(`${metadata} WHERE e.board_id = ? AND e.retired_at IS NULL AND e.expires_at > ?`);
  const publishable = db.prepare('SELECT name FROM board_versions WHERE board_id = ? AND id = ?');
  const active = db.prepare(`${metadata} JOIN boards b ON b.id = e.board_id AND b.owner_id = e.owner_id
    JOIN board_members m ON m.board_id = b.id AND m.user_id = e.owner_id AND m.role = 'owner'
    WHERE e.id = ? AND e.retired_at IS NULL AND e.expires_at > ? AND ${personal}
      AND NOT EXISTS (SELECT 1 FROM scim_directory_users s WHERE s.user_id = e.owner_id AND s.active = 0)`);
  const content = db.prepare(`SELECT v.snapshot, p.presentation FROM board_versions v
    LEFT JOIN board_version_presentations p ON p.version_id = v.id WHERE v.board_id = ? AND v.id = ?`);
  const insert = db.prepare(`INSERT INTO board_version_embeds (id, board_id, owner_id, version_id, parent_origin, days, created_at, expires_at, digest)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertScope = db.prepare('INSERT INTO board_version_embed_scopes (embed_id, frame_id) VALUES (?, ?)');
  const remove = db.prepare(`UPDATE board_version_embeds SET digest = NULL, retired_at = ?, reason = 'revoked'
    WHERE board_id = ? AND id = ? AND retired_at IS NULL`);
  const expireBoard = db.prepare(`UPDATE board_version_embeds SET digest = NULL, retired_at = expires_at, reason = 'expired'
    WHERE board_id = ? AND retired_at IS NULL AND expires_at <= ?`);
  const expireBatch = db.prepare(`UPDATE board_version_embeds SET digest = NULL, retired_at = expires_at, reason = 'expired' WHERE id IN (
    SELECT id FROM board_version_embeds WHERE retired_at IS NULL AND expires_at <= ? ORDER BY expires_at, id LIMIT 64)`);

  function eligible(boardId) { return Boolean(appOrigin && eligibleBoard.get(boardId)); }

  function authorizeOwner(boardId, userId) {
    const board = requireOwner(boardId, userId);
    if (board.owner_id !== userId || !eligible(boardId)) throw unavailable();
  }

  function publicPublication(id) {
    if (!appOrigin || typeof id !== 'string' || !uuid.test(id)) throw unavailable();
    const row = active.get(id, now());
    const parentOrigin = httpsOrigin(row?.parent_origin);
    if (!row || !parentOrigin || parentOrigin === appOrigin) throw unavailable();
    return { row, parentOrigin };
  }

  function found(id, token) {
    if (!validToken(token)) throw unavailable();
    const { row } = publicPublication(id);
    const expected = digestForScope(tokenDigest(token), row.frame_id);
    if (!timingSafeEqual(Buffer.from(row.digest, 'hex'), expected)) throw unavailable();
    return { row, stamp: JSON.stringify([row.version_id, row.name, readTags(row.board_id)]) };
  }
  function read(id, token) {
    const { row } = found(id, token);
    const expiresAt = iso(row.expires_at);
    const version = content.get(row.board_id, row.version_id);
    if (!version) throw unavailable();
    const objects = JSON.parse(version.snapshot);
    const colors = visible => {
      const tagColors = carriedTagColors(readTags(row.board_id), visible);
      return tagColors.length ? { tagColors } : {};
    };
    if (row.frame_id) {
      const scoped = projectVersionEmbedFrame(objects, row.frame_id);
      if (!scoped) throw unavailable();
      const frame = scoped.find(object => object.id === row.frame_id);
      const title = Array.from(frame.text?.trim() || boardWord('publishedArea')).slice(0, 120).join('');
      return { title, objects: scoped.map(portableObject), frameId: row.frame_id, frameIds: [row.frame_id], ...colors(scoped), expiresAt };
    }
    const presentation = version.presentation ? JSON.parse(version.presentation) : null;
    return { title: row.name, objects: objects.map(portableObject), frameIds: presentation?.frameIds ?? [],
      ...(presentation?.background !== undefined && { background: presentation.background }), ...colors(objects), expiresAt };
  }

  return {
    eligible,
    isPublished: boardId => Boolean(current.get(boardId, now())),
    current(boardId, userId) {
      return transaction(() => {
        authorizeOwner(boardId, userId);
        const row = current.get(boardId, now());
        return { embed: row ? summary(row) : null };
      }, 'DEFERRED');
    },
    publish(boardId, userId, input) {
      return transaction(() => {
        authorizeOwner(boardId, userId);
        const { id, versionId, parentOrigin, days, digest, frameId } = versionEmbedInput(input, appOrigin);
        const storedDigest = digestForScope(Buffer.from(digest, 'hex'), frameId).toString('hex');
        const time = now();
        const previous = byId.get(id);
        if (previous) {
          if (previous.board_id !== boardId || previous.owner_id !== userId) throw unavailable();
          if (previous.retired_at !== null || previous.expires_at <= time) throw unavailable();
          if (previous.version_id !== versionId || previous.parent_origin !== parentOrigin || previous.days !== days
            || (previous.frame_id ?? undefined) !== frameId || previous.digest !== storedDigest) {
            throw new RequestError(409, 'version_embed_request_changed', 'Cet identifiant désigne une autre publication.');
          }
          return { embed: summary(previous), created: false };
        }
        if (current.get(boardId, time)) throw new RequestError(409, 'version_embed_exists', 'Retirez la publication active avant d’en créer une autre.');
        const version = publishable.get(boardId, versionId);
        if (!version) throw unavailable();
        if (frameId && !projectVersionEmbedFrame(JSON.parse(content.get(boardId, versionId).snapshot), frameId)) {
          throw invalid('Choisissez une zone de cette version.');
        }
        const expiresAt = time + days * dayMs;
        expireBoard.run(boardId, time);
        insert.run(id, boardId, userId, versionId, parentOrigin, days, time, expiresAt, storedDigest);
        if (frameId) insertScope.run(id, frameId);
        return { embed: summary({ id, version_id: versionId, name: version.name, parent_origin: parentOrigin, days, created_at: time,
          expires_at: expiresAt, frame_id: frameId }), created: true };
      });
    },
    revoke(boardId, userId, id) {
      return transaction(() => {
        authorizeOwner(boardId, userId);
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
    /** Le droit de lire, et ce dont dépend la réponse : une version ne change plus, sauf son nom et les couleurs d’étiquettes. */
    authorize(id, token) {
      return transaction(() => { const { stamp } = found(id, token); return { stamp, veil: '' }; }, 'DEFERRED');
    },
    /** La réponse entière, déjà écrite. */
    answer(id, token) {
      return transaction(() => {
        const { stamp } = found(id, token);
        return { body: Buffer.from(JSON.stringify(read(id, token))), stamp, veil: '' };
      }, 'DEFERRED');
    },
    pruneExpired() { return expireBatch.run(now()).changes; },
  };
}
