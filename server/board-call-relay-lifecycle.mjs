import { randomUUID } from 'node:crypto';

const groupCapacity = 25;

/**
 * The injected operations report definitive results for the supplied private relay room.
 * createRoom returns true only after creation has settled successfully.
 * deleteRoom returns 'deleted' or 'not_found'. inspectRoom confirms absence with 'absent'.
 * verifyRelayStopped returns true only if the exact relay incarnation in the target has verifiably
 * stopped and none of its pending operations can reach a replacement. This proof covers the whole
 * incarnation. Its roomName identifies the first request while the proof check is in flight.
 * The caller supplies the canonical immutable relayInstance from trusted supervision, with a fresh
 * id on every restart. Operations must address the captured incarnation rather than looking up the
 * current relay address. The frozen shape alone does not establish that an object is canonical.
 * The caller allocates each generation once at the admission boundary and rechecks isOpen after
 * awaits before authorizing signaling. This component holds no history of retired generation ids.
 * A handle's ready promise reports an outcome without rejecting and does not grant authorization.
 */
export function createBoardCallRelayLifecycle({ createRoom, deleteRoom, inspectRoom, verifyRelayStopped }) {
  if ([createRoom, deleteRoom, inspectRoom].some(operation => typeof operation !== 'function')
    || (verifyRelayStopped !== undefined && typeof verifyRelayStopped !== 'function')) {
    throw new TypeError('Relay lifecycle needs create, delete and inspection operations.');
  }
  const boards = new Map();
  const handles = new WeakMap();
  const stoppedInstances = new WeakSet();
  const stopChecks = new WeakMap();

  function open({ boardId, generation, relayInstance }) {
    if (typeof boardId !== 'string' || !boardId || typeof generation !== 'string' || !generation) return null;
    if (!relayInstance || typeof relayInstance !== 'object' || !Object.isFrozen(relayInstance)
      || typeof relayInstance.id !== 'string' || !relayInstance.id || stoppedInstances.has(relayInstance)) return null;
    const previous = boards.get(boardId);
    if (previous) {
      return !previous.fenced && previous.handle.generation === generation && previous.relayInstance === relayInstance
        ? previous.handle : null;
    }

    const roomName = randomUUID();
    const target = Object.freeze({ roomName, relayInstanceId: relayInstance.id });
    const ready = Promise.withResolvers();
    const handle = Object.freeze({ boardId, generation, ...target, ready: ready.promise });
    const entry = { handle, relayInstance, target, ready, fenced: false, created: false, confirmed: false, cutoff: null, stopCheck: null };
    boards.set(boardId, entry);
    handles.set(handle, entry);
    void Promise.resolve()
      .then(() => {
        if (!stoppedInstances.has(relayInstance)) return createRoom({ ...target, maxParticipants: groupCapacity });
      })
      .then(result => result === true, () => false)
      .then(created => {
        if (stoppedInstances.has(relayInstance)) return;
        entry.created = created;
        if (!created) {
          entry.fenced = true;
          ready.resolve({ status: 'indeterminate' });
          return;
        }
        ready.resolve(entry.fenced ? { status: 'withdrawing' } : { status: 'open', roomName });
      });
    return handle;
  }

  function isOpen(handle) {
    const entry = handles.get(handle);
    return !!entry && entry.created && !entry.fenced;
  }

  function finishCutoff(entry, attempt, result) {
    if (!attempt || entry.cutoff !== attempt) return;
    entry.cutoff = null;
    attempt.resolve(result);
  }

  function confirmCutoff(entry) {
    const { boardId } = entry.handle;
    if (boards.get(boardId) !== entry) return;
    entry.fenced = true;
    entry.confirmed = true;
    boards.delete(boardId);
    finishCutoff(entry, entry.cutoff, true);
  }

  async function confirmRoomAbsent(entry) {
    try {
      const deletion = await deleteRoom(entry.target);
      if (entry.confirmed || stoppedInstances.has(entry.relayInstance)) return true;
      if (deletion !== 'deleted' && deletion !== 'not_found') return false;
      return await inspectRoom(entry.target) === 'absent';
    } catch { return false; }
  }

  function cutoff(handle) {
    const entry = handles.get(handle);
    if (!entry) return Promise.resolve(false);
    if (entry.confirmed) return Promise.resolve(true);
    if (entry.cutoff) return entry.cutoff.promise;
    entry.fenced = true;
    const attempt = Promise.withResolvers();
    entry.cutoff = attempt;
    void handle.ready.then(async () => {
      if (entry.confirmed) return;
      if (stoppedInstances.has(entry.relayInstance) || (entry.created && await confirmRoomAbsent(entry))) {
        confirmCutoff(entry);
      } else finishCutoff(entry, attempt, false);
    });
    return attempt.promise;
  }

  function markRelayStopped(relayInstance) {
    stoppedInstances.add(relayInstance);
    for (const entry of boards.values()) {
      if (entry.relayInstance !== relayInstance) continue;
      entry.fenced = true;
      entry.ready.resolve({ status: 'withdrawing' });
      if (entry.cutoff || entry.stopCheck) confirmCutoff(entry);
    }
  }

  function checkRelayStopped(entry, deadline) {
    const { relayInstance, target } = entry;
    const current = stopChecks.get(relayInstance);
    if (current && !(deadline < current.deadline)) return current.promise;
    const check = { deadline, promise: null };
    check.promise = Promise.resolve()
      .then(() => verifyRelayStopped(target, deadline))
      .then(result => result === true, () => false)
      .then(stopped => {
        if (stopChecks.get(relayInstance) === check) stopChecks.delete(relayInstance);
        if (stopped) markRelayStopped(relayInstance);
        return stopped;
      });
    stopChecks.set(relayInstance, check);
    return check.promise;
  }

  function verifyStop(handle, deadline) {
    const entry = handles.get(handle);
    if (!entry) return Promise.resolve(false);
    if (stoppedInstances.has(entry.relayInstance)) {
      confirmCutoff(entry);
      return Promise.resolve(true);
    }
    entry.fenced = true;
    if (!verifyRelayStopped) return Promise.resolve(false);
    if (entry.stopCheck && !(deadline < entry.stopCheck.deadline)) return entry.stopCheck.promise;
    const check = { deadline, promise: checkRelayStopped(entry, deadline) };
    entry.stopCheck = check;
    void check.promise.then(() => { if (entry.stopCheck === check) entry.stopCheck = null; });
    return check.promise;
  }

  function reconcile(handle, deadline) {
    return handles.get(handle)?.created ? cutoff(handle) : verifyStop(handle, deadline);
  }

  return { open, isOpen, cutoff, reconcile, verifyStop };
}
