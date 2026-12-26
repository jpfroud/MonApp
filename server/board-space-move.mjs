import { sealedName } from './former-name.mjs';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';
import { signedBy } from './process-keys.mjs';

export const boardSpaceMoveSchema = `
  CREATE TABLE IF NOT EXISTS board_space_moves (
    board_id TEXT PRIMARY KEY REFERENCES organization_boards(board_id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version > 0),
    receipt TEXT NOT NULL CHECK (length(receipt) = 64),
    expires_at INTEGER NOT NULL
  ) STRICT, WITHOUT ROWID;
`;

const lifetimeMs = 5 * 60 * 1000;
const previewTokenPattern = /^(\d{13})\.([A-Za-z0-9_-]{43})$/u;

export const boardSpaceMoveChanged = () => new RequestError(409, 'board_space_move_changed',
  'Les effets du déplacement ont changé. Vérifiez le nouvel aperçu avant de confirmer.');

export function boardSpaceMoveInput(input, isPreview) {
  const value = requireRecord(input);
  const keys = isPreview ? ['destinationSpaceId', 'draftScope'] : ['destinationSpaceId', 'draftScope', 'previewToken'];
  if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) {
    throw invalid('Paramètres de déplacement du tableau invalides.');
  }
  const destinationSpaceId = identifier(value.destinationSpaceId);
  const draftScope = identifier(value.draftScope);
  if (isPreview) return { destinationSpaceId, draftScope };
  if (typeof value.previewToken !== 'string' || !previewTokenPattern.test(value.previewToken)) throw boardSpaceMoveChanged();
  return { destinationSpaceId, draftScope, previewToken: value.previewToken };
}

export function boardSpaceMoveImpact(rows, roleLevels) {
  const impact = { gained: 0, lost: 0, promoted: 0, demoted: 0, unchanged: 0 };
  for (const { active, previous, next } of rows) {
    if (!active) continue;
    if (previous === next) {
      if (previous) impact.unchanged++;
    } else if (!previous) impact.gained++;
    else if (!next) impact.lost++;
    else if (roleLevels.get(next) > roleLevels.get(previous)) impact.promoted++;
    else impact.demoted++;
  }
  return impact;
}

export function createBoardSpaceMoveReceipts(db, key = randomBytes(32)) {
  const stored = db.prepare('SELECT version, receipt, expires_at FROM board_space_moves WHERE board_id = ?');
  const save = db.prepare(`INSERT INTO board_space_moves (board_id, version, receipt, expires_at) VALUES (?, 1, ?, ?)
    ON CONFLICT(board_id) DO UPDATE SET version = version + 1, receipt = excluded.receipt, expires_at = excluded.expires_at`);

  function signature(expires, basis, secret = key) {
    return createHmac('sha256', secret).update('canevif:board-space-move:preview:v1\0')
      .update(JSON.stringify([expires, basis])).digest('base64url');
  }

  function receipt(token, binding) {
    return createHash('sha256').update(`${sealedName}:board-space-move:receipt:v1\0`)
      .update(JSON.stringify([token, binding])).digest('hex');
  }

  return {
    read: boardId => stored.get(boardId),
    issue(time, basis) {
      const expires = time + lifetimeMs;
      return { token: `${expires}.${signature(expires, basis)}`, expiresAt: new Date(expires).toISOString() };
    },
    verify(time, token, basis) {
      const parsed = previewTokenPattern.exec(token);
      if (!parsed) throw boardSpaceMoveChanged();
      const expires = Number(parsed[1]);
      if (expires <= time || expires > time + lifetimeMs) throw boardSpaceMoveChanged();
      if (!signedBy(key, secret => timingSafeEqual(Buffer.from(parsed[2]), Buffer.from(signature(expires, basis, secret))))) throw boardSpaceMoveChanged();
      return expires;
    },
    matches(row, time, token, binding) {
      return !!row && row.expires_at > time && row.receipt === receipt(token, binding);
    },
    record(boardId, expires, token, binding) {
      save.run(boardId, receipt(token, binding), expires);
    },
  };
}
