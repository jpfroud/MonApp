import { sealedName } from './former-name.mjs';
import { createHash } from 'node:crypto';
import { identifier, invalid, RequestError, requireRecord, signature } from './validation.mjs';

const receiptsPerBoard = 256;
const receiptStateLimit = 8192;
export const connectorStepReceiptSchema = [
  'CREATE TABLE IF NOT EXISTS board_connector_step_receipts (',
  'ordinal INTEGER PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,',
  'actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, request_id TEXT NOT NULL,',
  'request_digest TEXT NOT NULL CHECK(length(request_digest) = 64),',
  'state TEXT NOT NULL CHECK(octet_length(state) <= ' + receiptStateLimit + ' AND json_valid(state)),',
  'UNIQUE(board_id, actor_id, request_id)) STRICT;',
  'CREATE INDEX IF NOT EXISTS board_connector_step_receipts_by_board ON board_connector_step_receipts(board_id, ordinal DESC);',
].join('\n');

export function connectorStepInput(value) {
  const { action, requestId, draftScope, previousRequestId, connectorId, observedRevision, anchor } = requireRecord(value);
  const base = { action, requestId: identifier(requestId), draftScope: identifier(draftScope) };
  if (action === 'insert' && Object.keys(value).length === 6 && Number.isSafeInteger(observedRevision)
    && observedRevision >= 0 && typeof anchor === 'string' && anchor.length > 0 && anchor.length <= 4096) {
    return { ...base, connectorId: identifier(connectorId), observedRevision, anchor };
  }
  if ((action === 'undo' || action === 'redo') && Object.keys(value).length === 4) {
    return { ...base, previousRequestId: identifier(previousRequestId) };
  }
  throw invalid('La commande d’insertion dans le connecteur est invalide.');
}

export const connectorStepConflict = () => new RequestError(409, 'connector_step_changed',
  'La liaison, une de ses formes ou une référence a changé. Vérifiez le diagramme avant de reprendre.');

export const connectorStepDigest = value => createHash('sha256').update(`${sealedName}:connector-step:v1\0`).update(signature(value)).digest('hex');

export function createConnectorStepReceipts(db) {
  const find = db.prepare('SELECT request_digest, state FROM board_connector_step_receipts WHERE board_id = ? AND actor_id = ? AND request_id = ?');
  const insert = db.prepare('INSERT INTO board_connector_step_receipts (board_id, actor_id, request_id, request_digest, state) VALUES (?, ?, ?, ?, ?)');
  const trim = db.prepare('DELETE FROM board_connector_step_receipts WHERE board_id = ? AND ordinal < (SELECT ordinal FROM board_connector_step_receipts WHERE board_id = ? ORDER BY ordinal DESC LIMIT 1 OFFSET ' + (receiptsPerBoard - 1) + ')');
  return {
    replay(boardId, actor, input) {
      const row = find.get(boardId, actor, input.requestId);
      if (!row) return undefined;
      if (row.request_digest !== connectorStepDigest(input)) throw connectorStepConflict();
      return JSON.parse(row.state).receipt;
    },
    previous(boardId, actor, input) {
      const row = find.get(boardId, actor, input.previousRequestId);
      if (!row) throw connectorStepConflict();
      const saved = JSON.parse(row.state);
      if (saved.scope !== input.draftScope || (input.action === 'undo') !== (saved.action !== 'undo')) throw connectorStepConflict();
      return saved;
    },
    record(boardId, actor, input, state) {
      insert.run(boardId, actor, input.requestId, connectorStepDigest(input), JSON.stringify(state));
      trim.run(boardId, boardId);
    },
  };
}
