import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { invalid, RequestError, requireRecord } from './validation.mjs';

export const activityAudienceTable = (table, activities) => `
  CREATE TABLE ${table} (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL UNIQUE,
    activity_id TEXT NOT NULL,
    owner_id TEXT NOT NULL REFERENCES users(id),
    code_hash TEXT NOT NULL UNIQUE CHECK (length(code_hash) = 64 AND code_hash NOT GLOB '*[^0-9a-f]*'),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
    FOREIGN KEY (board_id, activity_id) REFERENCES ${activities}(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
`;

export const activityAudienceSessionsTable = (table, audiences) => `
  CREATE TABLE ${table} (
    token_hash TEXT PRIMARY KEY CHECK (length(token_hash) = 64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
    audience_id TEXT NOT NULL REFERENCES ${audiences}(id) ON DELETE CASCADE,
    scope TEXT NOT NULL UNIQUE,
    participant_id TEXT NOT NULL UNIQUE
  ) STRICT, WITHOUT ROWID;
`;

export const activityAudienceSchema = `
  ${activityAudienceTable('IF NOT EXISTS board_activity_audiences', 'board_activities')}
  ${activityAudienceSessionsTable('IF NOT EXISTS board_activity_audience_sessions', 'board_activity_audiences')}
  CREATE INDEX IF NOT EXISTS board_activity_audiences_expiry ON board_activity_audiences(expires_at, id);
  CREATE INDEX IF NOT EXISTS board_activity_audiences_owner ON board_activity_audiences(owner_id);
  CREATE INDEX IF NOT EXISTS board_activity_audience_sessions_by_audience ON board_activity_audience_sessions(audience_id);
`;

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const codePattern = /^(?:[0-9A-HJKMNP-TV-Z]{10}|[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5})$/u;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/u;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const minute = 60_000;
const audienceLimit = 512;
const sessionLimit = 20_000;
const audienceSessionLimit = 2000;
const notAvailable = () => new RequestError(404, 'activity_audience_unavailable', 'Ce code de participation est indisponible.');
const accessUnavailable = () => new RequestError(401, 'activity_audience_unavailable', 'Cette participation a expiré ou a été fermée.');
const atCapacity = () => new RequestError(429, 'activity_audience_limit', 'La capacité de participation est atteinte.');
const inviteChanged = () => new RequestError(409, 'activity_audience_changed', 'L’invitation a changé. Actualisez son état avant de continuer.');

function digest(domain, value) {
  return createHash('sha256').update(`monapp:activity-audience:${domain}:`).update(value).digest('hex');
}

export function audienceSessionHash(rawToken) {
  return typeof rawToken === 'string' && tokenPattern.test(rawToken) ? digest('session', rawToken) : null;
}

function codeInput(value) {
  if (typeof value !== 'string' || value.length > 64) throw notAvailable();
  const typed = value.trim();
  if (!/^[A-Za-z0-9-]+$/u.test(typed)) throw notAvailable();
  const code = typed.toUpperCase();
  if (!codePattern.test(code)) throw notAvailable();
  return code.replace('-', '');
}

function freshCode() {
  return Array.from(randomBytes(10), byte => alphabet[byte & 31]).join('');
}

const expiresAt = row => new Date(row.expires_at).toISOString();
const summary = row => ({ id: row.id, activityId: row.activity_id, expiresAt: expiresAt(row) });
const remainingSeconds = (row, time) => Math.floor((row.expires_at - time) / 1000);

export function createActivityAudience(db, { transaction, requireBoard, activities, now = Date.now }) {
  const personal = `NOT EXISTS (SELECT 1 FROM organization_boards o WHERE o.board_id = b.id)
    AND NOT EXISTS (SELECT 1 FROM scim_directory_users d WHERE d.user_id = b.owner_id AND d.active = 0)`;
  const activeBoard = `FROM board_activity_audiences a JOIN boards b
    ON b.id = a.board_id AND b.owner_id = a.owner_id AND b.archived = 0 AND ${personal}`;
  const statement = Object.fromEntries(Object.entries({
    eligible: `SELECT 1 FROM boards b WHERE b.id = ? AND b.owner_id = ? AND b.archived = 0 AND ${personal}`,
    current: 'SELECT id, activity_id, expires_at FROM board_activity_audiences WHERE board_id = ? AND expires_at > ?',
    byCode: `SELECT a.id, a.board_id, a.activity_id, a.expires_at ${activeBoard} WHERE a.code_hash = ? AND a.expires_at > ?`,
    session: `SELECT a.id, a.board_id, a.activity_id, a.expires_at, s.scope, s.participant_id ${activeBoard}
      JOIN board_activity_audience_sessions s ON s.audience_id = a.id WHERE s.token_hash = ? AND a.expires_at > ?`,
    storedSession: 'SELECT 1 FROM board_activity_audience_sessions WHERE token_hash = ?',
    insert: `INSERT INTO board_activity_audiences (id, board_id, activity_id, owner_id, code_hash, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(code_hash) DO NOTHING`,
    insertSession: 'INSERT INTO board_activity_audience_sessions (token_hash, audience_id, scope, participant_id) VALUES (?, ?, ?, ?)',
    deleteSession: 'DELETE FROM board_activity_audience_sessions WHERE token_hash = ?',
    deleteBoard: 'DELETE FROM board_activity_audiences WHERE board_id = ?',
    deleteOwner: 'DELETE FROM board_activity_audiences WHERE owner_id = ?',
    deleteGrant: 'DELETE FROM board_activity_audiences WHERE board_id = ? AND id = ?',
    advanceGrant: 'UPDATE board_activity_audiences SET activity_id = ? WHERE board_id = ? AND id = ?',
    deleteExpiredBoardGrant: 'DELETE FROM board_activity_audiences WHERE board_id = ? AND expires_at <= ?',
    prune: `DELETE FROM board_activity_audiences WHERE id IN (
      SELECT id FROM board_activity_audiences WHERE expires_at <= ? ORDER BY expires_at, id LIMIT 4)`,
    countGrants: 'SELECT count(*) AS total FROM board_activity_audiences',
    countSessions: 'SELECT count(*) AS total FROM board_activity_audience_sessions',
    countSeats: 'SELECT count(*) AS total FROM board_activity_audience_sessions WHERE audience_id = ?',
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  function authorizeOwner(boardId, ownerId) {
    const board = requireBoard(boardId, ownerId, role => role === 'owner');
    if (board.owner_id !== ownerId || !statement.eligible.get(boardId, ownerId)) throw notAvailable();
  }

  function current(boardId, time) {
    const row = statement.current.get(boardId, time);
    return { audience: row ? summary(row) : null };
  }

  function session(sessionHash, time) {
    return sessionHash ? statement.session.get(sessionHash, time) : undefined;
  }

  function pinned(sessionHash, scope, time) {
    const active = session(sessionHash, time);
    return active?.scope === scope ? active : undefined;
  }

  function guestResult(sessionRow, result, time) {
    return { scope: sessionRow.scope, expiresAt: expiresAt(sessionRow), expiresInMs: sessionRow.expires_at - time, activity: result.activity };
  }

  return {
    current(boardId, ownerId) {
      return transaction(() => {
        authorizeOwner(boardId, ownerId);
        return current(boardId, now());
      }, 'DEFERRED');
    },
    issue(boardId, ownerId, input) {
      const { activityId, lifetimeMinutes } = requireRecord(input);
      if (typeof activityId !== 'string' || !uuidPattern.test(activityId) ||
        !Number.isSafeInteger(lifetimeMinutes) || lifetimeMinutes < 5 || lifetimeMinutes > 60) {
        throw invalid('La participation doit cibler une activité et durer de 5 à 60 minutes.');
      }
      const activityKey = activityId.toLowerCase();
      return transaction(() => {
        authorizeOwner(boardId, ownerId);
        const time = now();
        if (!activities.audienceOpen(boardId, activityKey)) {
          throw new RequestError(409, 'activity_closed', 'Ouvrez l’activité avant d’inviter des participants.');
        }
        if (statement.current.get(boardId, time)) {
          throw new RequestError(409, 'activity_audience_exists', 'Ce tableau a déjà un code de participation actif.');
        }
        statement.deleteExpiredBoardGrant.run(boardId, time);
        if (statement.countGrants.get().total >= audienceLimit) {
          statement.prune.run(time);
          if (statement.countGrants.get().total >= audienceLimit) throw atCapacity();
        }
        const id = randomUUID();
        const expires = time + lifetimeMinutes * minute;
        for (let attempt = 0; attempt < 8; attempt++) {
          const code = freshCode();
          if (statement.insert.run(id, boardId, activityKey, ownerId, digest('code', code), time, expires).changes) {
            return { audience: summary({ id, activity_id: activityKey, expires_at: expires }), code };
          }
        }
        throw new RequestError(503, 'activity_audience_busy', 'La création du code est momentanément indisponible.');
      });
    },
    revoke(boardId, ownerId, id) {
      if (typeof id !== 'string' || !uuidPattern.test(id)) throw invalid('Identifiant de participation invalide.');
      return transaction(() => {
        authorizeOwner(boardId, ownerId);
        statement.deleteGrant.run(boardId, id.toLowerCase());
        return current(boardId, now());
      });
    },
    advance(boardId, ownerId, input) {
      const { id, expectedActivityId, activityId } = requireRecord(input);
      if ([id, expectedActivityId, activityId].some(value => typeof value !== 'string' || !uuidPattern.test(value))) {
        throw invalid('Invitation ou activité invalide.');
      }
      return transaction(() => {
        authorizeOwner(boardId, ownerId);
        const time = now();
        const previous = statement.current.get(boardId, time);
        if (previous?.id !== id) throw inviteChanged();
        if (previous.activity_id === activityId) return { audience: summary(previous) };
        if (previous.activity_id !== expectedActivityId) throw inviteChanged();
        if (!activities.audienceClosed(boardId, expectedActivityId) || !activities.audienceOpen(boardId, activityId)) {
          throw new RequestError(409, 'activity_changed', 'Clôturez l’activité précédente et ouvrez celle à partager.');
        }
        statement.advanceGrant.run(activityId, boardId, id);
        return current(boardId, time);
      });
    },
    join(value, previousSessionHash) {
      const hash = digest('code', codeInput(value));
      return transaction(() => {
        const time = now();
        const audience = statement.byCode.get(hash, time);
        if (!audience) throw notAvailable();
        const maxAgeSeconds = remainingSeconds(audience, time);
        const previous = session(previousSessionHash, time);
        if (previous?.id === audience.id) {
          const { activity } = activities.readAudience(audience.board_id, audience.activity_id, previous.participant_id);
          return { scope: previous.scope, maxAgeSeconds, activity };
        }
        if (maxAgeSeconds < 1 || !activities.audienceOpen(audience.board_id, audience.activity_id)) throw notAvailable();
        if (statement.countSeats.get(audience.id).total >= audienceSessionLimit) throw atCapacity();
        const replacesSeat = previousSessionHash && statement.storedSession.get(previousSessionHash);
        if (!replacesSeat && statement.countSessions.get().total >= sessionLimit) {
          statement.prune.run(time);
          if (statement.countSessions.get().total >= sessionLimit) throw atCapacity();
        }
        const token = randomBytes(32).toString('base64url');
        const scope = randomUUID();
        const participantId = randomUUID();
        if (replacesSeat) statement.deleteSession.run(previousSessionHash);
        statement.insertSession.run(audienceSessionHash(token), audience.id, scope, participantId);
        const { activity } = activities.readAudience(audience.board_id, audience.activity_id, participantId);
        return { scope, token, maxAgeSeconds, activity };
      });
    },
    read(sessionHash, scope, ifNoneMatch) {
      return transaction(() => {
        const time = now();
        const active = pinned(sessionHash, scope, time);
        if (!active) throw accessUnavailable();
        const tag = `"${active.scope}.${active.activity_id}"`;
        if (ifNoneMatch === tag && activities.audienceClosed(active.board_id, active.activity_id)) {
          return { tag, notModified: true };
        }
        const result = guestResult(active, activities.readAudience(active.board_id, active.activity_id, active.participant_id), time);
        return result.activity?.active === false ? { ...result, tag } : result;
      }, 'DEFERRED');
    },
    answer(sessionHash, scope, input) {
      return transaction(() => {
        const time = now();
        const active = pinned(sessionHash, scope, time);
        if (!active) throw accessUnavailable();
        return guestResult(active, activities.answerAudience(active.board_id, active.activity_id, active.participant_id, input), time);
      });
    },
    leave(sessionHash, scope) {
      return transaction(() => {
        if (!pinned(sessionHash, scope, now())) return false;
        return statement.deleteSession.run(sessionHash).changes > 0;
      });
    },
    revokeBoard(boardId) { return statement.deleteBoard.run(boardId).changes > 0; },
    revokeOwner(ownerId) { return statement.deleteOwner.run(ownerId).changes; },
    prune() { return transaction(() => statement.prune.run(now()).changes); },
  };
}
