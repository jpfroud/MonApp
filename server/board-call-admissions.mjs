import { randomUUID } from 'node:crypto';

const groupCapacity = 25;

export function createBoardCallAdmissions(generation) {
  if (typeof generation !== 'string' || !generation) throw new TypeError('An admission registry needs a generation.');
  const accounts = new Map();
  let accepting = true;

  function entryOf(admission) {
    const entry = accounts.get(admission?.accountId);
    return entry?.admission === admission ? entry : undefined;
  }

  function reserve({ accountId, sessionId, socket }) {
    if (!accepting || !accountId || !sessionId || !socket) return { status: 'call_unavailable' };
    const entry = accounts.get(accountId);
    if (entry?.phase === 'withdrawing') return { status: 'call_unavailable' };
    if (entry) {
      const { admission } = entry;
      if (admission.sessionId !== sessionId || admission.socket !== socket) return { status: 'call_account_joined' };
      return { status: 'reserved', admission };
    }
    if (accounts.size >= groupCapacity) return { status: 'call_full' };
    const admission = Object.freeze({ generation, accountId, sessionId, socket, mediaIdentity: randomUUID() });
    accounts.set(accountId, { admission, phase: 'reserved' });
    return { status: 'reserved', admission };
  }

  function activate(admission) {
    const entry = entryOf(admission);
    if (!accepting || !entry || entry.phase === 'withdrawing') return false;
    entry.phase = 'active';
    return true;
  }

  function isActive({ generation: requestedGeneration, accountId, sessionId, socket, mediaIdentity }) {
    if (!accepting || requestedGeneration !== generation) return false;
    const entry = accounts.get(accountId);
    if (entry?.phase !== 'active') return false;
    const { admission } = entry;
    return admission.sessionId === sessionId && admission.socket === socket && admission.mediaIdentity === mediaIdentity;
  }

  function fence(admission) {
    const entry = entryOf(admission);
    if (!entry || entry.phase === 'withdrawing') return false;
    entry.phase = 'withdrawing';
    return true;
  }

  function confirmRemoval(admission) {
    if (entryOf(admission)?.phase !== 'withdrawing') return false;
    accounts.delete(admission.accountId);
    return true;
  }

  function close() {
    accepting = false;
    const withdrawing = [];
    for (const entry of accounts.values()) {
      entry.phase = 'withdrawing';
      withdrawing.push(entry.admission);
    }
    return withdrawing;
  }

  return { reserve, activate, isActive, fence, confirmRemoval, close };
}
