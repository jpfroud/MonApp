import { randomUUID } from 'node:crypto';
import { clusterAnchors, clusterCommits, clusterPositionOperations, noteClusterChanged, noteClusterLayoutDigest } from './note-clusters.mjs';
import { atomicLifecycleMessageLimit, boardObjectInput, RequestError } from './validation.mjs';

function copyFields(object) {
  const { id, x, y, frameParentId, groupId, fromId, toId, prototypeTargetId, prototypeBranch, ...content } = object;
  return content;
}

export function tagClusterSource(_boardId, selection) {
  const evidence = selection.map(({ anchor, object }) => {
    const tags = object.tags ?? [];
    return { id: anchor.id, tags, ...(tags.length > 1 && { content: copyFields(object) }) };
  });
  return { evidence };
}

function layoutDigest(selection, placements) {
  return noteClusterLayoutDigest(clusterAnchors(selection, placements));
}

function binding(board, userId, hash, input, selection, options, evidence, authorization) {
  const base = [board.id, userId, hash, input.draftScope, input.requestId, input.noteIds, authorization, clusterAnchors(selection), noteClusterLayoutDigest(evidence)];
  return options ? [...base, options] : base;
}

function planBasis(selection, options, source) {
  return noteClusterLayoutDigest([clusterAnchors(selection), options ?? null, source.evidence]);
}

function creationObjects(plan, byId) {
  return [
    ...plan.groups.map(({ frame }) => frame),
    ...plan.copies.map(({ id, sourceId, x, y, parentId }) => boardObjectInput({ ...copyFields(byId.get(sourceId).object),
      id, x, y, frameParentId: parentId })),
  ];
}

function withDimensions(plan, byId) {
  const dimensions = id => {
    const { w, h } = byId.get(id).anchor;
    return { w, h };
  };
  return { groups: plan.groups, notes: plan.notes.map(note => ({ ...note, ...dimensions(note.id) })),
    copies: plan.copies.map(copy => ({ ...copy, ...dimensions(copy.sourceId) })) };
}

export function createNotePartitionClusterCommands(receipts, {
  transaction, requireContext, requireCopy, readSelection, objectRow, requireSceneBudget, writeOperationBatch, objectsReferenced,
  namespace, planNotes, readSource, readOptions = () => undefined, requirePlan = () => {}, dispatchPlan, checkPlanCapacity,
}) {
  function prepare(board, userId, requestId, selection, options, source, prepared) {
    if (dispatchPlan && (prepared?.requestId !== requestId || prepared.basis !== planBasis(selection, options, source))) throw noteClusterChanged();
    const plan = dispatchPlan ? prepared.plan : planNotes(selection.map(({ object }) => object), { ...options, requestId }, source.data);
    requirePlan(board, options, plan);
    if (plan.copies.length) requireCopy(board);
    const byId = new Map(selection.map(item => [item.anchor.id, item]));
    const created = creationObjects(plan, byId);
    if (created.some(({ id }) => objectRow(board.id, id))) throw noteClusterChanged();
    const updates = clusterPositionOperations(selection, plan.notes);
    const operations = [...created.map(object => ({ id: randomUUID(), kind: 'create', object })), ...updates];
    const commits = clusterCommits(operations, userId, board.revision + 1);
    if (Buffer.byteLength(JSON.stringify({ type: 'ops', operations: commits })) > atomicLifecycleMessageLimit) {
      throw new RequestError(413, 'note_tag_cluster_too_large', 'Le lot de post-it est trop volumineux. Réduisez la sélection.');
    }
    if (plan.copies.length) {
      const positionGrowth = updates.reduce((bytes, { objectId, patch }) => {
        const { object } = byId.get(objectId);
        return bytes + Buffer.byteLength(JSON.stringify({ ...object, ...patch })) - Buffer.byteLength(JSON.stringify(object));
      }, 0);
      requireSceneBudget(board.id, created, positionGrowth);
    }
    return { plan, byId, created, operations, source };
  }

  function record(board, userId, action, input, { operations, frameIds, copyIds, state }) {
    const written = writeOperationBatch(board, userId, operations, `${namespace}-${input.requestId}`, input.draftScope);
    if (written.rejection) return written;
    if (written.duplicate) throw noteClusterChanged();
    const { revisions } = written;
    const receipt = { requestId: input.requestId, frameId: frameIds[0], frameIds, copyIds,
      firstRevision: revisions[0], lastRevision: revisions.at(-1) };
    receipts.record(board.id, userId, action, input, { ...state, action, draftScope: input.draftScope, receipt });
    return { receipt, commits: clusterCommits(operations, userId, revisions[0]) };
  }

  function applyPlan(board, userId, action, input, options, { plan, byId, created, operations, source }) {
    const original = plan.notes.map(({ id, before }) => ({ id, ...before }));
    const ordered = original.map(({ id }) => byId.get(id));
    const evidenceById = new Map(source.evidence.map(item => [item.id, item]));
    const state = {
      original, options, selectionDigest: layoutDigest(ordered, plan.notes),
      sourceDigest: noteClusterLayoutDigest(original.map(({ id }) => evidenceById.get(id))),
      created: created.map((object, index) => ({ id: object.id, generation: board.revision + index + 1, digest: noteClusterLayoutDigest(object) })),
    };
    return record(board, userId, action, input, { operations, state, frameIds: plan.groups.map(({ frame }) => frame.id),
      copyIds: plan.copies.map(({ id }) => id) });
  }

  function undoPlan(board, userId, input, selection, previous) {
    const deleted = [...previous.created].reverse().map(({ id, generation, digest }) => {
      const current = objectRow(board.id, id);
      if (!current || current.deleted || current.created_revision !== generation || noteClusterLayoutDigest(JSON.parse(current.payload)) !== digest) {
        throw noteClusterChanged();
      }
      return { id: randomUUID(), kind: 'delete', objectId: id, expectedCreatedRevision: generation };
    });
    if (objectsReferenced(board.id, deleted.map(({ objectId }) => objectId))) {
      throw new RequestError(409, 'note_cluster_referenced', 'Une zone ou une copie a reçu une référence. Retirez cette référence avant d’annuler le regroupement.');
    }
    const { frameIds, copyIds } = previous.receipt;
    const operations = [...clusterPositionOperations(selection, previous.original), ...deleted];
    const state = { original: previous.original, options: previous.options,
      selectionDigest: layoutDigest(selection, previous.original), sourceDigest: previous.sourceDigest };
    return record(board, userId, 'undo', input, { operations, state, frameIds, copyIds });
  }

  function readRequest(action, boardId, userId, hash, input, principal, { beforePlanning, prepared } = {}) {
    const time = Date.now();
    const { board, authorization } = requireContext(boardId, userId, hash, input.draftScope, time, principal);
    if (prepared && prepared.authorization !== authorization) throw noteClusterChanged();
    const direction = action === 'history' ? input.direction : action;
    if (action !== 'preview') {
      const replay = receipts.replay(boardId, userId, direction, input);
      if (replay) return { replay };
    }
    let selection, options;
    if (action === 'history') {
      const previous = receipts.previous(boardId, userId, input.previousRequestId, input.draftScope);
      if ((direction === 'redo') !== (previous.action === 'undo')) throw noteClusterChanged();
      if (direction === 'redo') beforePlanning?.();
      selection = readSelection(boardId, previous.original.map(({ id }) => id));
      if (layoutDigest(selection) !== previous.selectionDigest) throw noteClusterChanged();
      if (direction === 'undo') return { board, direction, selection, previous };
      const source = readSource(boardId, selection);
      if (noteClusterLayoutDigest(source.evidence) !== previous.sourceDigest) throw noteClusterChanged();
      return { time, board, authorization, direction, selection, options: previous.options, source };
    }
    beforePlanning?.();
    selection = readSelection(boardId, input.noteIds);
    options = readOptions(input);
    const source = readSource(boardId, selection);
    if (action === 'apply') receipts.verify(time, input.previewToken, binding(board, userId, hash, input, selection, options, source.evidence, authorization));
    return { time, board, authorization, direction, selection, options, source };
  }

  async function preparePlan(action, boardId, userId, hash, input, signal, principal) {
    signal?.throwIfAborted();
    const context = transaction(() => readRequest(action, boardId, userId, hash, input, principal, { beforePlanning: checkPlanCapacity }), 'DEFERRED');
    if (context.replay || context.direction === 'undo') return undefined;
    const { selection, options, source, authorization } = context;
    const { requestId, draftScope } = input;
    const basis = planBasis(selection, options, source);
    const requireUnchangedAuthorization = () => transaction(() => {
      const current = requireContext(boardId, userId, hash, draftScope, Date.now(), principal);
      if (current.authorization !== authorization) throw noteClusterChanged();
    }, 'DEFERRED');
    const plan = await dispatchPlan(selection.map(({ object }) => object), { ...options, requestId }, {
      signal, beforeDispatch: requireUnchangedAuthorization,
    }).catch(error => {
      signal?.throwIfAborted();
      requireUnchangedAuthorization();
      throw error;
    });
    signal?.throwIfAborted();
    return { requestId, authorization, basis, plan };
  }

  return {
    ...(dispatchPlan && { preparePlan }),
    preview(boardId, userId, hash, input, principal, prepared) {
      return transaction(() => {
        const { time, board, authorization, selection, options, source } = readRequest('preview', boardId, userId, hash, input, principal, { prepared });
        const { plan, byId } = prepare(board, userId, input.requestId, selection, options, source, prepared);
        return { ...withDimensions(plan, byId), token: receipts.issue(time, binding(board, userId, hash, input, selection, options, source.evidence, authorization)) };
      }, 'DEFERRED');
    },
    apply(boardId, userId, hash, input, principal, prepared) {
      const result = transaction(() => {
        const { board, replay, selection, options, source } = readRequest('apply', boardId, userId, hash, input, principal, { prepared });
        if (replay) return { receipt: replay, commits: [] };
        return applyPlan(board, userId, 'apply', input, options, prepare(board, userId, input.requestId, selection, options, source, prepared));
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    history(boardId, userId, hash, input, principal, prepared) {
      const result = transaction(() => {
        const { board, direction, replay, selection, previous, options, source } = readRequest('history', boardId, userId, hash, input, principal, { prepared });
        if (replay) return { receipt: replay, commits: [] };
        if (direction === 'undo') return undoPlan(board, userId, input, selection, previous);
        return applyPlan(board, userId, direction, input, options, prepare(board, userId, input.requestId, selection, options, source, prepared));
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
  };
}
