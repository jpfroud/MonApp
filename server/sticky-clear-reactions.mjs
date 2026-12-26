import { createHash } from 'node:crypto';
import { stickyClearBatchInput } from './sticky-clear.mjs';
import { atomicUpdateMessageLimit, identifier, invalid, requireRecord, RequestError, signature } from './validation.mjs';
import { stickyReactionCounterTable } from './sticky-reaction-counter-schema.mjs';
import { stickyReactionCompensationReceipts as receipts, stickyReactionCompensationNotes as notes,
  stickyReactionCompensationEntries as entries } from './sticky-reaction-compensation-schema.mjs';
import { deletedObjectRecoveryWindowMs } from './deleted-objects.mjs';

export const stickyClearReactionBatchType = 'op-batch-sticky-clear-reactions';
export const stickyReactionCompensationChanged = () => new RequestError(409, 'sticky_reaction_compensation_changed',
  'Les réactions ou leur historique ont changé. Vérifiez la sélection avant de réessayer.');
export const stickyReactionCompensationUnavailable = () => new RequestError(409, 'sticky_reaction_compensation_unavailable',
  'Les réactions de ce lot ne peuvent plus être restituées.');
export const stickyReactionCompensationFull = () => new RequestError(409, 'sticky_reaction_compensation_full',
  'La récupération de ce lot dépasserait la capacité disponible. Réduisez la sélection ou réessayez plus tard.');

const maximumEntries = 8192;
const boardReceiptLimit = 100;
const boardEntryLimit = 32768;
const totalReceiptLimit = 2048;
const totalEntryLimit = 262144;
const isCounter = value => Number.isSafeInteger(value) && value >= 0;

// The V1 parser remains strict. The new envelope carries only opaque counter
// witnesses; compensated identities are always collected on the server.
export function stickyClearReactionBatchInput(input) {
  const detail = requireRecord(input.stickyClear);
  const { direction, observedRevision, items, rootOperationId, previousOperationId } = detail;
  if (input.type !== stickyClearReactionBatchType || Object.keys(input).length !== 5 || Object.keys(detail).length !== 5
    || !['clear', 'restore', 'redo'].includes(direction) || !Array.isArray(items) || items.length < 1 || items.length > 200
    || (direction === 'clear' ? rootOperationId !== null || previousOperationId !== null
      : !rootOperationId || !previousOperationId)) throw invalid('Le reçu et les témoins des réactions sont requis.');
  if (direction !== 'clear') { identifier(rootOperationId); identifier(previousOperationId); }
  const witnesses = [], content = items.map(item => {
    const { createdRevision, counter, ...values } = requireRecord(item);
    if (!Number.isSafeInteger(createdRevision) || !isCounter(counter)) throw invalid('Témoin de réaction invalide.');
    witnesses.push({ objectId: values.objectId, createdRevision, counter });
    return values;
  });
  const batch = stickyClearBatchInput({ ...input, type: 'op-batch-sticky-clear', stickyClear: {
    direction: direction === 'restore' ? 'restore' : 'clear', observedRevision, items: content,
  } }, { allowEmpty: true, allowLook: false });
  const largest = { ...input, id: identifier(input.id).padEnd(36, '0'), operations: batch.operations.map((operation, index) => ({
    ...operation, id: operation.id.padEnd(36, '0'), patch: {
      text: content[index].text, tags: content[index].tags, linkUrl: content[index].linkUrl,
    },
  })), stickyClear: { ...detail, direction: 'restore', observedRevision: Number.MAX_SAFE_INTEGER,
    rootOperationId: (rootOperationId ?? batch.operations[0].id).padEnd(36, '0'),
    previousOperationId: (previousOperationId ?? batch.operations[0].id).padEnd(36, '0'),
    items: items.map(item => ({ ...item, counter: Number.MAX_SAFE_INTEGER, createdRevision: -Number.MAX_SAFE_INTEGER })),
  } };
  if (Buffer.byteLength(JSON.stringify(largest)) > atomicUpdateMessageLimit) throw invalid('Cette action groupée serait trop volumineuse à annuler.');
  return { ...batch, reactions: { direction, rootOperationId, previousOperationId, witnesses } };
}

export function stickyClearReactionContentHash(batch) {
  return createHash('sha256').update(signature(batch.items)).digest('hex');
}

export function createStickyReactionCompensation(db, { now, eligibleReactor }) {
  const receiptById = db.prepare(`SELECT * FROM ${receipts} WHERE board_id = ? AND actor_id = ? AND receipt_id = ?`);
  const receiptByHead = db.prepare(`SELECT * FROM ${receipts} WHERE board_id = ? AND actor_id = ? AND head_operation_id = ?`);
  const cohort = db.prepare(`SELECT object_id, created_revision, expected_counter FROM ${notes}
    WHERE board_id = ? AND actor_id = ? AND receipt_id = ? ORDER BY object_id`);
  const storedEntries = db.prepare(`SELECT object_id, reactor_id, kind FROM ${entries}
    WHERE board_id = ? AND actor_id = ? AND receipt_id = ? ORDER BY object_id, reactor_id, kind`);
  const currentWitness = db.prepare(`SELECT n.created_revision, coalesce(c.counter, 0) AS counter FROM board_objects n
    LEFT JOIN ${stickyReactionCounterTable} c ON c.board_id = n.board_id AND c.object_id = n.id AND c.created_revision = n.created_revision
    WHERE n.board_id = ? AND n.id = ? AND n.deleted = 0 AND json_extract(n.payload, '$.type') = 'sticky'`);
  const currentEntries = db.prepare(`SELECT user_id AS reactor_id, kind FROM board_sticky_reactions
    WHERE board_id = ? AND object_id = ? AND created_revision = ? ORDER BY user_id, kind LIMIT ?`);
  const remove = db.prepare('DELETE FROM board_sticky_reactions WHERE board_id = ? AND object_id = ? AND created_revision = ?');
  const restore = db.prepare('INSERT INTO board_sticky_reactions (board_id, object_id, created_revision, user_id, kind) VALUES (?, ?, ?, ?, ?)');
  const putReceipt = db.prepare(`INSERT INTO ${receipts} VALUES (?, ?, ?, ?, ?, 'cleared', ?, ?, ?, ?)`);
  const putNote = db.prepare(`INSERT INTO ${notes} VALUES (?, ?, ?, ?, ?, ?)`);
  const putEntry = db.prepare(`INSERT INTO ${entries} VALUES (?, ?, ?, ?, ?, ?)`);
  const advanceNote = db.prepare(`UPDATE ${notes} SET expected_counter = ? WHERE board_id = ? AND actor_id = ? AND receipt_id = ?
    AND object_id = ? AND created_revision = ? AND expected_counter = ?`);
  const advanceReceipt = db.prepare(`UPDATE ${receipts} SET state = ?, head_operation_id = ? WHERE board_id = ? AND actor_id = ? AND receipt_id = ?
    AND head_operation_id = ? AND state = ?`);
  const entryCount = db.prepare(`SELECT count(*) AS count FROM ${entries} WHERE board_id = ? AND actor_id = ? AND receipt_id = ?`);
  const originHash = db.prepare(`SELECT revision, json_extract(payload, '$.stickyClearReactionContentHash') AS hash FROM board_operations
    WHERE board_id = ? AND user_id = ? AND operation_id = ?`);
  const scopeExists = db.prepare('SELECT 1 FROM board_draft_scopes WHERE board_id = ? AND user_id = ? AND draft_scope = ?');
  const countBoard = db.prepare(`SELECT count(*) AS receipts, coalesce(sum(reaction_count), 0) AS entries FROM ${receipts} WHERE board_id = ?`);
  const countTotal = db.prepare(`SELECT count(*) AS receipts, coalesce(sum(reaction_count), 0) AS entries FROM ${receipts}`);
  const expired = db.prepare(`DELETE FROM ${receipts} WHERE (board_id, actor_id, receipt_id) IN (
    SELECT board_id, actor_id, receipt_id FROM ${receipts} WHERE expires_at <= ? ORDER BY expires_at LIMIT 64)`);
  const hasExpired = db.prepare(`SELECT 1 FROM ${receipts} WHERE expires_at <= ? LIMIT 1`);

  function requireTransaction() {
    if (!db.isTransaction) throw new Error('Reaction compensation requires an active write transaction');
  }

  function prune() {
    requireTransaction();
    const cutoff = now();
    return expired.run(cutoff).changes;
  }

  function confirmed(boardId, actorId, scope, headOperationId) {
    requireTransaction();
    const receipt = receiptByHead.get(boardId, actorId, headOperationId);
    if (!receipt || receipt.draft_scope !== scope || receipt.expires_at <= now()) return null;
    const key = [boardId, actorId, receipt.receipt_id];
    const head = originHash.get(boardId, actorId, headOperationId), root = originHash.get(...key);
    const witnesses = cohort.all(...key);
    if (!scopeExists.get(boardId, actorId, scope) || !head?.hash || head.hash !== root?.hash
      || witnesses.length !== receipt.note_count || entryCount.get(...key).count !== receipt.reaction_count) return null;
    return { rootOperationId: receipt.receipt_id, headOperationId,
      observedRevision: head.revision + receipt.note_count - 1,
      witnesses: witnesses.map(row => ({ objectId: row.object_id,
        createdRevision: row.created_revision, counter: row.expected_counter })) };
  }

  function prepare(boardId, actorId, scope, batch, contentHash) {
    requireTransaction();
    const { direction, rootOperationId, previousOperationId, witnesses } = batch.reactions;
    if (!scopeExists.get(boardId, actorId, scope)) throw stickyReactionCompensationUnavailable();
    // Account for expired rows before reserving space. Each delete invalidates
    // its complete private cohort through the schema's foreign keys.
    const time = now();
    while (hasExpired.get(time)) expired.run(time);
    const first = direction === 'clear';
    const restoring = direction === 'restore';
    const key = [boardId, actorId, rootOperationId ?? batch.operations[0].id];
    const actorsChecked = new Set();
    function checkActor(reactorId) {
      if (actorsChecked.has(reactorId)) return;
      if (!eligibleReactor(boardId, reactorId)) throw stickyReactionCompensationUnavailable();
      actorsChecked.add(reactorId);
    }
    let captured;
    if (first) {
      captured = [];
    } else {
      const receipt = receiptById.get(...key);
      if (!receipt || receipt.draft_scope !== scope || receipt.expires_at <= time || receipt.head_operation_id !== previousOperationId
        || receipt.state !== (restoring ? 'cleared' : 'restored') || receipt.note_count !== witnesses.length
        || originHash.get(...key)?.hash !== contentHash) throw stickyReactionCompensationUnavailable();
      const head = originHash.get(boardId, actorId, previousOperationId);
      if (!head || batch.observedRevision !== head.revision + receipt.note_count - 1) throw stickyReactionCompensationChanged();
      captured = storedEntries.all(...key);
      if (captured.length !== receipt.reaction_count) throw stickyReactionCompensationUnavailable();
    }
    const prior = first ? null : new Map(cohort.all(...key).map(row => [row.object_id, row]));
    const reactionRows = new Map(witnesses.map(({ objectId }) => [objectId, []]));
    for (const row of captured) {
      if (!reactionRows.has(row.object_id)) throw stickyReactionCompensationUnavailable();
      reactionRows.get(row.object_id).push(row);
      checkActor(row.reactor_id);
    }
    if (prior && prior.size !== witnesses.length) throw stickyReactionCompensationUnavailable();
    const plans = witnesses.map(witness => {
      const { objectId, createdRevision, counter } = witness;
      const present = currentWitness.get(boardId, objectId);
      const previous = prior?.get(objectId);
      if (!present || present.created_revision !== createdRevision || present.counter !== counter
        || (prior && (!previous || previous.created_revision !== createdRevision || previous.expected_counter !== counter))) {
        throw stickyReactionCompensationChanged();
      }
      const live = currentEntries.all(boardId, objectId, createdRevision, first ? maximumEntries - captured.length + 1 : maximumEntries + 1);
      if (first) {
        if (captured.length + live.length > maximumEntries) throw stickyReactionCompensationFull();
        for (const row of live) {
          checkActor(row.reactor_id);
          const capturedRow = { object_id: objectId, ...row };
          captured.push(capturedRow);
          reactionRows.get(objectId).push(capturedRow);
        }
      } else {
        const expected = reactionRows.get(objectId).map(({ reactor_id, kind }) => ({ reactor_id, kind }));
        if (signature(live) !== signature(restoring ? [] : expected)) throw stickyReactionCompensationChanged();
      }
      const amount = reactionRows.get(objectId).length;
      if (!Number.isSafeInteger(counter + amount)) throw stickyReactionCompensationFull();
      return { objectId, createdRevision, beforeCounter: counter, afterCounter: counter + amount, captured: reactionRows.get(objectId) };
    });
    if (first) {
      if (!captured.length && !batch.items.some(item => item.text || item.tags.length || item.linkUrl || item.textFormat)) {
        throw invalid('Les post-it sont déjà vides.');
      }
      const board = countBoard.get(boardId), total = countTotal.get();
      if (board.receipts >= boardReceiptLimit || total.receipts >= totalReceiptLimit
        || board.entries + captured.length > boardEntryLimit || total.entries + captured.length > totalEntryLimit) {
        throw stickyReactionCompensationFull();
      }
    }
    return function commit(headOperationId) {
      requireTransaction();
      if (first && putReceipt.run(...key, headOperationId, scope, plans.length, captured.length, time, time + deletedObjectRecoveryWindowMs).changes !== 1) {
        throw stickyReactionCompensationUnavailable();
      }
      for (const { objectId, createdRevision, beforeCounter, afterCounter, captured: rows } of plans) {
        if (restoring) {
          for (const row of rows) {
            if (restore.run(boardId, objectId, createdRevision, row.reactor_id, row.kind).changes !== 1) throw stickyReactionCompensationChanged();
          }
        } else if (remove.run(boardId, objectId, createdRevision).changes !== rows.length) throw stickyReactionCompensationChanged();
        const current = currentWitness.get(boardId, objectId);
        if (!current || current.created_revision !== createdRevision || current.counter !== afterCounter) throw stickyReactionCompensationChanged();
        const written = first ? putNote.run(...key, objectId, createdRevision, afterCounter)
          : advanceNote.run(afterCounter, ...key, objectId, createdRevision, beforeCounter);
        if (written.changes !== 1) throw stickyReactionCompensationUnavailable();
      }
      const state = restoring ? 'restored' : 'cleared';
      if (first) {
        for (const row of captured) {
          if (putEntry.run(...key, row.object_id, row.reactor_id, row.kind).changes !== 1) throw stickyReactionCompensationUnavailable();
        }
      } else if (advanceReceipt.run(state, headOperationId, ...key, previousOperationId, restoring ? 'cleared' : 'restored').changes !== 1) {
        throw stickyReactionCompensationUnavailable();
      }
      const result = confirmed(boardId, actorId, scope, headOperationId);
      const receipt = receiptById.get(...key);
      const actualEntries = storedEntries.all(...key);
      const expectedEntries = new Set(captured.map(signature));
      if (!result || receipt?.state !== state || result.rootOperationId !== key[2] || result.witnesses.length !== plans.length
        || actualEntries.length !== captured.length || actualEntries.some(row => !expectedEntries.has(signature(row)))) throw stickyReactionCompensationUnavailable();
      const actualWitnesses = new Map(result.witnesses.map(witness => [witness.objectId, witness]));
      if (plans.some(({ objectId, createdRevision, afterCounter }) => {
        const actual = actualWitnesses.get(objectId);
        return !actual || actual.createdRevision !== createdRevision || actual.counter !== afterCounter;
      })) throw stickyReactionCompensationUnavailable();
      return result;
    };
  }
  return { prepare, confirmed, prune };
}
