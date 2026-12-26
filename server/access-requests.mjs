import { randomUUID } from 'node:crypto';
import { organizationSsoBoardVisibility } from './organization-sso-gate.mjs';
import { invalid, RequestError } from './validation.mjs';

export const accessRequestSchema = `
  CREATE TABLE IF NOT EXISTS board_access_requests (
    board_id TEXT NOT NULL REFERENCES boards(id),
    requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL UNIQUE,
    requested_role TEXT NOT NULL CHECK (requested_role IN ('viewer', 'commenter', 'editor')),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('pending', 'decided')),
    PRIMARY KEY (board_id, requester_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_access_requests_pending ON board_access_requests(board_id, expires_at) WHERE state = 'pending';
  CREATE INDEX IF NOT EXISTS board_access_requests_expiry ON board_access_requests(expires_at);

  CREATE TABLE IF NOT EXISTS board_access_request_limits (
    user_id TEXT NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    reset_at INTEGER NOT NULL,
    submissions INTEGER NOT NULL
  ) STRICT, WITHOUT ROWID;
`;

const submitRoles = new Set(['viewer', 'commenter', 'editor']);
const submitWindow = 10 * 60_000;
const submitLimit = 20;
const pendingLimit = 200;
const pendingLifetime = 30 * 86_400_000;
const decisionLifetime = 86_400_000;
const isOwner = (role) => role === 'owner';

export function accessRequestRole(role) {
  if (!submitRoles.has(role)) throw invalid('Rôle demandé invalide.');
  return role;
}

export function accessRequestDecision({ action, role }) {
  if (action === 'dismiss') return { action };
  if (action === 'approve') return { action, role: accessRequestRole(role) };
  throw invalid('Décision de demande d’accès invalide.');
}

export function createAccessRequests(db, { requireBoard, transaction, updateMembership, roleLevels, canRequestBoard, addressFor, canSubmit = () => true, ssoVisibilityFor }) {
  const statement = Object.fromEntries(Object.entries({
    board: `SELECT b.owner_id, m.role FROM boards b
      LEFT JOIN board_members m ON m.board_id = b.id AND m.user_id = ? WHERE b.id = ? AND b.archived = 0`,
    submitLimit: `INSERT INTO board_access_request_limits (user_id, reset_at, submissions) VALUES (?, ?, 1)
      ON CONFLICT (user_id) DO UPDATE SET
        reset_at = CASE WHEN reset_at <= ? THEN excluded.reset_at ELSE reset_at END,
        submissions = CASE WHEN reset_at <= ? THEN 1 ELSE submissions + 1 END
      WHERE reset_at <= ? OR submissions < ?`,
    prune: `DELETE FROM board_access_requests WHERE id IN (
      SELECT id FROM board_access_requests WHERE expires_at <= ? ORDER BY expires_at LIMIT 64
    )`,
    previous: 'SELECT * FROM board_access_requests WHERE board_id = ? AND requester_id = ?',
    countPending: `SELECT count(*) AS count FROM board_access_requests
      WHERE board_id = ? AND state = 'pending' AND expires_at > ?`,
    submit: `INSERT INTO board_access_requests (id, board_id, requester_id, requested_role, created_at, expires_at, state)
      VALUES (?, ?, ?, ?, ?, ?, 'pending')
      ON CONFLICT (board_id, requester_id) DO UPDATE SET id = excluded.id, requested_role = excluded.requested_role,
        created_at = excluded.created_at, expires_at = excluded.expires_at, state = 'pending'`,
    raiseRole: 'UPDATE board_access_requests SET requested_role = ? WHERE id = ?',
    pending: `SELECT r.id, r.requested_role, r.created_at, u.id AS user_id, u.name, u.email, m.role AS current_role
      FROM board_access_requests r JOIN users u ON u.id = r.requester_id
      LEFT JOIN board_members m ON m.board_id = r.board_id AND m.user_id = r.requester_id
      WHERE r.board_id = ? AND r.state = 'pending' AND r.expires_at > ? ORDER BY r.created_at, r.id`,
    byId: `SELECT r.*, m.role AS current_role FROM board_access_requests r
      LEFT JOIN board_members m ON m.board_id = r.board_id AND m.user_id = r.requester_id
      WHERE r.board_id = ? AND r.id = ?`,
    decide: "UPDATE board_access_requests SET state = 'decided', expires_at = ? WHERE id = ?",
    discardBoardRequestsByMember: `UPDATE board_access_requests SET state = 'decided', expires_at = ?
      WHERE requester_id = ? AND board_id IN (SELECT value FROM json_each(?)) AND state = 'pending' AND expires_at > ?`,
    discardBoard: 'DELETE FROM board_access_requests WHERE board_id = ?',
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  /** Demandes reçues sur ses propres tableaux, et les siennes qui lui donnent maintenant le droit voulu. */
  const noticeQueries = scope => ({
    received: `SELECT r.id, r.board_id, b.name AS board_name, r.requested_role, r.created_at, u.name, u.email
      FROM board_access_requests r JOIN boards b ON b.id = r.board_id AND b.archived = 0 AND b.owner_id = :user
      JOIN board_members own ON own.board_id = b.id AND own.user_id = b.owner_id
      JOIN users u ON u.id = r.requester_id
      WHERE r.state = 'pending' AND r.expires_at > :time ${scope} ORDER BY r.created_at DESC, r.id LIMIT 50`,
    accepted: `SELECT r.id, r.board_id, b.name AS board_name, r.requested_role, r.expires_at, m.role
      FROM board_access_requests r JOIN boards b ON b.id = r.board_id AND b.archived = 0
      JOIN board_members m ON m.board_id = r.board_id AND m.user_id = r.requester_id
      WHERE r.requester_id = :user AND r.state = 'decided' AND r.expires_at > :time ${scope} ORDER BY r.expires_at DESC, r.id LIMIT 50`,
  });
  const prepared = scope => Object.fromEntries(Object.entries(noticeQueries(scope)).map(([name, sql]) => [name, db.prepare(sql)]));
  const notice = prepared('');
  const scopedNotice = ssoVisibilityFor ? prepared(`AND ${organizationSsoBoardVisibility('b.id', ':ssoAllowed')}`) : null;

  const level = (role) => roleLevels.get(role) ?? 0;

  function markDecided(request, time) {
    statement.decide.run(time + decisionLifetime, request.id);
  }

  return {
    /** Pour la cloche. Une demande écartée n’est pas annoncée : seul un droit au moins égal à celui demandé l’est. */
    notices(userId, principal) {
      return transaction(() => {
        const allowed = ssoVisibilityFor?.(userId, principal) ?? null;
        const queries = allowed === null ? notice : scopedNotice;
        const parameters = { user: userId, time: Date.now(), ...(allowed !== null && { ssoAllowed: allowed }) };
        return {
          received: queries.received.all(parameters).map(row => ({ id: row.id, boardId: row.board_id, boardName: row.board_name,
            requestedRole: row.requested_role, requester: { name: row.name, email: addressFor(row.board_id, userId, row.email) }, createdAt: new Date(row.created_at).toISOString() })),
          accepted: queries.accepted.all(parameters).filter(row => level(row.role) >= level(row.requested_role)).map(row => ({
            id: row.id, boardId: row.board_id, boardName: row.board_name, role: row.role,
            decidedAt: new Date(row.expires_at - decisionLifetime).toISOString() })),
        };
      }, 'DEFERRED');
    },
    submit(boardId, userId, role, principal) {
      return transaction(() => {
        const time = Date.now();
        if (!statement.submitLimit.run(userId, time + submitWindow, time, time, time, submitLimit).changes) return null;
        statement.prune.run(time);
        const board = statement.board.get(userId, boardId);
        const currentLevel = level(board?.role);
        const requestedLevel = level(role);
        if (!board || currentLevel >= requestedLevel || !canRequestBoard(boardId, userId) || !canSubmit(boardId, userId, principal)) return null;
        const previous = statement.previous.get(boardId, userId);
        if (previous && previous.expires_at > time) {
          const previousLevel = level(previous.requested_role);
          if (previous.state === 'pending') {
            if (previousLevel >= requestedLevel) return null;
            statement.raiseRole.run(role, previous.id);
            return board.owner_id;
          }
          if (currentLevel < previousLevel) return null;
        }
        if (statement.countPending.get(boardId, time).count >= pendingLimit) return null;
        statement.submit.run(randomUUID(), boardId, userId, role, time, time + pendingLifetime);
        return board.owner_id;
      });
    },
    list(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, isOwner, principal);
        return statement.pending.all(boardId, Date.now()).map((row) => ({
          id: row.id, requestedRole: row.requested_role, currentRole: row.current_role,
          requester: { userId: row.user_id, name: row.name, email: addressFor(boardId, userId, row.email) },
          createdAt: new Date(row.created_at).toISOString(),
        }));
      }, 'DEFERRED');
    },
    decide(boardId, ownerId, requestId, decision, principal) {
      return transaction(() => {
        requireBoard(boardId, ownerId, isOwner, principal);
        const request = statement.byId.get(boardId, requestId);
        if (!request) throw new RequestError(404, 'access_request_not_found', 'Demande d’accès introuvable.');
        const time = Date.now();
        if (request.state !== 'pending' || request.expires_at <= time) {
          throw new RequestError(409, 'access_request_closed', 'Cette demande d’accès est déjà traitée ou a expiré.');
        }
        if (decision.action === 'approve' && level(decision.role) > level(request.requested_role)) {
          throw invalid('Le rôle accordé doit être inférieur ou égal au rôle demandé.');
        }
        if (decision.action === 'approve' && !canRequestBoard(boardId, request.requester_id)) {
          throw new RequestError(409, 'access_request_closed', 'Cette demande d’accès est déjà traitée ou a expiré.');
        }
        markDecided(request, time);
        if (decision.action !== 'approve' || level(request.current_role) >= level(decision.role)) return null;
        updateMembership(boardId, request.requester_id, decision.role, { auditActorId: ownerId });
        return request.requester_id;
      });
    },
    discardFulfilled(boardId, userId, role) {
      const request = statement.previous.get(boardId, userId);
      const time = Date.now();
      if (request?.state === 'pending' && request.expires_at > time && level(role) >= level(request.requested_role)) {
        markDecided(request, time);
      }
    },
    discardMemberRequest(boardId, userId) {
      const request = statement.previous.get(boardId, userId);
      const time = Date.now();
      if (request?.state === 'pending' && request.expires_at > time) markDecided(request, time);
    },
    discardBoardRequestsByMember(userId, boards) {
      const time = Date.now();
      statement.discardBoardRequestsByMember.run(time + decisionLifetime, userId, boards, time);
    },
    discardBoard: (boardId) => statement.discardBoard.run(boardId),
  };
}
