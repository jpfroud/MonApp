import { sharedLimit } from './adjustable-share.mjs';
import { sealedName } from './former-name.mjs';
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
/** Part d’un propriétaire, pour qu’il ne prenne pas toutes les places de l’installation. */
const standardOwnerSessions = 4_000;
const ownerFull = () => new RequestError(429, 'activity_audience_limit', 'Cette animation n’a plus de place libre. Prévenez la personne qui l’anime.');
const ownerAudienceLimit = 64;
const notAvailable = () => new RequestError(404, 'activity_audience_unavailable', 'Ce code de participation est indisponible.');
const accessUnavailable = () => new RequestError(401, 'activity_audience_unavailable', 'Cette participation a expiré ou a été fermée.');
const atCapacity = () => new RequestError(429, 'activity_audience_limit', 'La capacité de participation est atteinte.');
const inviteChanged = () => new RequestError(409, 'activity_audience_changed', 'L’invitation a changé. Actualisez son état avant de continuer.');

function digest(domain, value) {
  return createHash('sha256').update(`${sealedName}:activity-audience:${domain}:`).update(value).digest('hex');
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

export function createActivityAudience(db, { transaction, requireBoard, organization, activities, recordBoardEvent, now = Date.now, ranking }) {
  const ownerSessionLimit = sharedLimit('CANEVIF_ACTIVITY_SEATS_PER_OWNER', standardOwnerSessions, sessionLimit);
  const activeOwner = 'NOT EXISTS (SELECT 1 FROM scim_directory_users d WHERE d.user_id = b.owner_id AND d.active = 0)';
  const scopeColumns = 'b.id AS board_id, b.owner_id, placement.organization_id, placement.space_id';
  const grantColumns = `a.id, a.activity_id, a.expires_at, ${scopeColumns},
    guard.organization_id AS guard_organization_id, guard.sponsor_session_hash, guard.basis AS guard_basis`;
  const activeBoard = `FROM board_activity_audiences a JOIN boards b
    ON b.id = a.board_id AND b.owner_id = a.owner_id AND b.archived = 0 AND ${activeOwner}
    LEFT JOIN organization_boards placement ON placement.board_id = b.id
    LEFT JOIN board_activity_audience_organization guard ON guard.audience_id = a.id`;
  const statement = Object.fromEntries(Object.entries({
    eligible: `SELECT ${scopeColumns} FROM boards b LEFT JOIN organization_boards placement ON placement.board_id = b.id
      WHERE b.id = ? AND b.owner_id = ? AND b.archived = 0 AND ${activeOwner}`,
    current: `SELECT ${grantColumns} ${activeBoard} WHERE a.board_id = ? AND a.expires_at > ?`,
    byCode: `SELECT ${grantColumns} ${activeBoard} WHERE a.code_hash = ? AND a.expires_at > ?`,
    session: `SELECT ${grantColumns}, s.scope, s.participant_id ${activeBoard}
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
    countOwnerGrants: 'SELECT count(*) AS total FROM board_activity_audiences WHERE owner_id = ? AND expires_at > ?',
    countOwnerSeats: `SELECT count(*) AS total FROM board_activity_audience_sessions s JOIN board_activity_audiences a ON a.id = s.audience_id
      WHERE a.owner_id = (SELECT owner_id FROM board_activity_audiences WHERE id = ?) AND s.token_hash IS NOT ? AND a.expires_at > ?`,
    countSeats: 'SELECT count(*) AS total FROM board_activity_audience_sessions WHERE audience_id = ?',
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  function ownerContext(boardId, ownerId, principal, time) {
    requireBoard(boardId, ownerId, role => role === 'owner', principal);
    const board = statement.eligible.get(boardId, ownerId);
    if (!board) throw notAvailable();
    const guard = board.organization_id ? organization.basis(board, principal?.sessionHash, time) : null;
    return { organizationId: board.organization_id, guard, available: !board.organization_id || guard !== null };
  }

  function allowed(row, time) {
    return row && organization.eligible(row, time) ? row : undefined;
  }

  function current(boardId, time) {
    const row = allowed(statement.current.get(boardId, time), time);
    return { audience: row ? summary(row) : null };
  }

  function session(sessionHash, time) {
    return sessionHash ? allowed(statement.session.get(sessionHash, time), time) : undefined;
  }

  function pinned(sessionHash, scope, time) {
    const active = session(sessionHash, time);
    return active?.scope === scope ? active : undefined;
  }

  function requirePinned(sessionHash, scope, time) {
    const active = pinned(sessionHash, scope, time);
    if (!active) throw accessUnavailable();
    return active;
  }

  function guestActivity(active, activity) {
    const mode = ranking?.modeFor(active);
    if (mode === undefined) return { activity };
    return { activity: activity?.active ? { ...activity, speedBonus: mode } : activity, quizRankingEnabled: true };
  }

  function guestResult(sessionRow, result, time) {
    return { scope: sessionRow.scope, expiresAt: expiresAt(sessionRow), expiresInMs: sessionRow.expires_at - time,
      ...guestActivity(sessionRow, result.activity) };
  }

  return {
    current(boardId, ownerId, principal) {
      return transaction(() => {
        const time = now();
        const context = ownerContext(boardId, ownerId, principal, time);
        if (!context.available) throw notAvailable();
        return current(boardId, time);
      }, 'DEFERRED');
    },
    issue(boardId, ownerId, input, principal) {
      const { activityId, lifetimeMinutes } = requireRecord(input);
      if (typeof activityId !== 'string' || !uuidPattern.test(activityId) ||
        !Number.isSafeInteger(lifetimeMinutes) || lifetimeMinutes < 5 || lifetimeMinutes > 60) {
        throw invalid('La participation doit cibler une activité et durer de 5 à 60 minutes.');
      }
      const activityKey = activityId.toLowerCase();
      return transaction(() => {
        const time = now();
        const context = ownerContext(boardId, ownerId, principal, time);
        if (!context.available) throw notAvailable();
        if (!activities.audienceOpen(boardId, activityKey)) {
          throw new RequestError(409, 'activity_closed', 'Ouvrez l’activité avant d’inviter des participants.');
        }
        const previous = statement.current.get(boardId, time);
        if (allowed(previous, time)) {
          throw new RequestError(409, 'activity_audience_exists', 'Ce tableau a déjà un code de participation actif.');
        }
        if (previous) statement.deleteGrant.run(boardId, previous.id);
        statement.deleteExpiredBoardGrant.run(boardId, time);
        const full = () => statement.countGrants.get().total >= audienceLimit || statement.countOwnerGrants.get(ownerId, time).total >= ownerAudienceLimit;
        if (full()) {
          statement.prune.run(time);
          if (full()) throw atCapacity();
        }
        const id = randomUUID();
        const requestedExpiry = time + lifetimeMinutes * minute;
        const expires = Math.min(requestedExpiry, context.guard?.sessionExpiresAt ?? requestedExpiry);
        if (expires - time < 1000) throw notAvailable();
        for (let attempt = 0; attempt < 8; attempt++) {
          const code = freshCode();
          if (statement.insert.run(id, boardId, activityKey, ownerId, digest('code', code), time, expires).changes) {
            if (context.guard) {
              organization.bind(id, context.organizationId, principal.sessionHash, context.guard.tag);
              recordBoardEvent(boardId, 'board.activity_audience.issued', ownerId);
            }
            return { audience: summary({ id, activity_id: activityKey, expires_at: expires }), code };
          }
        }
        throw new RequestError(503, 'activity_audience_busy', 'La création du code est momentanément indisponible.');
      });
    },
    revoke(boardId, ownerId, id, principal) {
      if (typeof id !== 'string' || !uuidPattern.test(id)) throw invalid('Identifiant de participation invalide.');
      return transaction(() => {
        const time = now();
        const context = ownerContext(boardId, ownerId, principal, time);
        const removed = statement.deleteGrant.run(boardId, id.toLowerCase()).changes > 0;
        if (removed && context.organizationId) recordBoardEvent(boardId, 'board.activity_audience.revoked', ownerId);
        return current(boardId, time);
      });
    },
    advance(boardId, ownerId, input, principal) {
      const { id, expectedActivityId, activityId } = requireRecord(input);
      if ([id, expectedActivityId, activityId].some(value => typeof value !== 'string' || !uuidPattern.test(value))) {
        throw invalid('Invitation ou activité invalide.');
      }
      return transaction(() => {
        const time = now();
        const context = ownerContext(boardId, ownerId, principal, time);
        if (!context.available) throw notAvailable();
        const previous = allowed(statement.current.get(boardId, time), time);
        if (previous?.id !== id) throw inviteChanged();
        if (previous.activity_id === activityId) return { audience: summary(previous) };
        if (previous.activity_id !== expectedActivityId) throw inviteChanged();
        if (!activities.audienceClosed(boardId, expectedActivityId) || !activities.audienceOpen(boardId, activityId)) {
          throw new RequestError(409, 'activity_changed', 'Clôturez l’activité précédente et ouvrez celle à partager.');
        }
        statement.advanceGrant.run(activityId, boardId, id);
        if (context.organizationId) recordBoardEvent(boardId, 'board.activity_audience.advanced', ownerId);
        return current(boardId, time);
      });
    },
    /** Refuse un code inconnu, sans rien écrire. */
    requireCode(value) {
      const hash = digest('code', codeInput(value));
      transaction(() => { const time = now(); if (!allowed(statement.byCode.get(hash, time), time)) throw notAvailable(); }, 'DEFERRED');
    },
    join(value, previousSessionHash) {
      const hash = digest('code', codeInput(value));
      return transaction(() => {
        const time = now();
        const audience = allowed(statement.byCode.get(hash, time), time);
        if (!audience) throw notAvailable();
        const maxAgeSeconds = remainingSeconds(audience, time);
        const previous = session(previousSessionHash, time);
        if (previous?.id === audience.id) {
          const { activity } = activities.readAudience(audience.board_id, audience.activity_id, previous.participant_id);
          return { scope: previous.scope, maxAgeSeconds, ...guestActivity(audience, activity) };
        }
        if (maxAgeSeconds < 1 || !activities.audienceOpen(audience.board_id, audience.activity_id)) throw notAvailable();
        if (statement.countSeats.get(audience.id).total >= audienceSessionLimit) throw atCapacity();
        if (statement.countOwnerSeats.get(audience.id, previousSessionHash ?? null, time).total >= ownerSessionLimit) {
          statement.prune.run(time);
          if (statement.countOwnerSeats.get(audience.id, previousSessionHash ?? null, time).total >= ownerSessionLimit) throw ownerFull();
        }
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
        return { scope, token, maxAgeSeconds, ...guestActivity(audience, activity) };
      });
    },
    read(sessionHash, scope, ifNoneMatch) {
      return transaction(() => {
        const time = now();
        const active = requirePinned(sessionHash, scope, time);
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
        const active = requirePinned(sessionHash, scope, time);
        return guestResult(active, activities.answerAudience(active.board_id, active.activity_id, active.participant_id, input, active.id), time);
      });
    },
    leave(sessionHash, scope) {
      return transaction(() => {
        if (!pinned(sessionHash, scope, now())) return false;
        return statement.deleteSession.run(sessionHash).changes > 0;
      });
    },
    ...(ranking && {
      // The presentation service uses this guard inside the same transaction as the ranking write.
      rankingGrant(boardId, ownerId, principal) {
        const time = now();
        const context = ownerContext(boardId, ownerId, principal, time);
        return context.available ? allowed(statement.current.get(boardId, time), time) ?? null : null;
      },
      readQuizRanking(sessionHash, scope, cursor) {
        return transaction(() => ranking.readGuest(requirePinned(sessionHash, scope, now()), cursor), 'DEFERRED');
      },
      enrollQuizRanking(sessionHash, scope) {
        return transaction(() => ranking.enrollGuest(requirePinned(sessionHash, scope, now())));
      },
    }),
    revokeBoard(boardId) { return statement.deleteBoard.run(boardId).changes > 0; },
    revokeOwner(ownerId) { return statement.deleteOwner.run(ownerId).changes; },
    prune() { return transaction(() => statement.prune.run(now()).changes); },
  };
}
