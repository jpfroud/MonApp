import { createHash } from 'node:crypto';
import { stickyLockBatchLimit } from './sticky-lock-batch.mjs';
import { identifier, invalid, requireRecord, RequestError, signature } from './validation.mjs';

const lockChanged = () => new RequestError(409, 'facilitator_lock_changed', 'La sélection ou ses verrous ont changé. Relisez leur état.');
const digest = value => createHash('sha256').update(signature(value)).digest('hex');

export function facilitatorLockBatchInput(input, confirm) {
  const { draftScope, observedRevision, objectIds, requestId, version, mode } = requireRecord(input);
  if (Object.keys(input).length !== (confirm ? 6 : 3) || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || !Array.isArray(objectIds) || objectIds.length < 2 || objectIds.length > stickyLockBatchLimit
    || new Set(objectIds).size !== objectIds.length) {
    throw invalid('La sélection du verrou d’animation est invalide.');
  }
  const selection = { draftScope: identifier(draftScope), observedRevision, objectIds: objectIds.map(identifier) };
  if (!confirm) return selection;
  if (typeof version !== 'string' || !/^[0-9a-f]{64}$/u.test(version) || !['facilitator', 'open'].includes(mode)) {
    throw invalid('La confirmation du verrou d’animation est invalide.');
  }
  return { ...selection, requestId: identifier(requestId), version, mode };
}

function receipt(requestId, changed, firstRevision) {
  return { requestId, changed, firstRevision, lastRevision: firstRevision + changed - 1 };
}

export function createFacilitatorLockBatches({ canvasBounds, changedSince, readTarget, previousOperation }) {
  return function prepare(board, userId, input, v3 = false) {
    const boardId = board.id;
    const { requestId, draftScope, observedRevision, objectIds, mode } = input;
    const requestDigest = requestId && digest([boardId, userId, input, ...(v3 ? ['facilitator-v3'] : [])]);
    // A confirmed request must survive later changes to the selection, including its inverse.
    if (requestId) {
      const previous = previousOperation(boardId, userId, requestId, draftScope);
      if (previous) {
        const saved = !previous.code && JSON.parse(previous.payload).facilitatorLockBatch;
        if (saved?.digest !== requestDigest || !Number.isInteger(saved.changed) || saved.changed < 1 || saved.changed > objectIds.length) {
          throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre opération.');
        }
        return { receipt: receipt(requestId, saved.changed, previous.revision) };
      }
    }

    if (observedRevision > board.revision || changedSince(boardId, observedRevision, objectIds)) throw lockChanged();
    const { bounds, version: boundsVersion } = canvasBounds(boardId);
    const counts = { open: 0, ordinary: 0, facilitator: 0 };
    const targets = objectIds.map(objectId => {
      const state = readTarget(boardId, objectId, bounds, v3);
      if (!state || state.generation > observedRevision) throw lockChanged();
      counts[state.mode]++;
      return { objectId, ...state };
    });
    const version = digest([boardId, userId, draftScope, observedRevision, boundsVersion, targets, ...(v3 ? ['facilitator-v3'] : [])]);
    if (!requestId) return { preview: { ...counts, version } };
    const changes = targets.filter(target => target.mode === (mode === 'facilitator' ? 'open' : 'facilitator'));
    if (input.version !== version || !changes.length) throw lockChanged();
    return {
      changes, proof: { digest: requestDigest, changed: changes.length },
      receipt: receipt(requestId, changes.length, board.revision + 1),
    };
  };
}
