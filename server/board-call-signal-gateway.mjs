import { STATUS_CODES } from 'node:http';
import { createBoardCallSignal } from './board-call-signal.mjs';
import { createBoardCallSignalBridge } from './board-call-signal-bridge.mjs';
import { respondToBoardCallValidation } from './board-call-signal-validate.mjs';

const preparationBudgetMs = 1200;
const maxPendingPreparations = 1024;

function rejectUpgrade(socket, status) {
  if (!socket.destroyed) socket.end(`HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`, () => socket.destroy());
}

/** Owns the live validation request and signal bridge for each exact admission.
 * allowNewTransport is a synchronous guard for validation and upgrades until the 101 response.
 * onEstablishedTransportLost synchronously reports the exact established bridge that was lost.
 * Closing an admission explicitly does not report a passive transport loss.
 */
export function createBoardCallSignalGateway({ isCurrentAdmission, allowNewTransport, onEstablishedTransportLost, ...selectionOptions }) {
  const selection = createBoardCallSignal(selectionOptions);
  const bridge = createBoardCallSignalBridge();
  const pending = new Set();
  const transports = new Map();
  let closed = false;

  function current(binding, newTransport = true) {
    if (closed || !binding || newTransport && binding.scope.expiresAt <= Date.now()) return false;
    const { admission, scope } = binding;
    try {
      return isCurrentAdmission(admission, scope) === true
        && (!newTransport || allowNewTransport === undefined || allowNewTransport(admission, scope) === true);
    } catch { return false; }
  }

  function track(admission) {
    const existing = transports.get(admission);
    if (existing) return existing;
    const state = { bridge: null, validation: null };
    transports.set(admission, state);
    return state;
  }

  function clearIfIdle(admission, state) {
    if (!state.bridge && !state.validation && transports.get(admission) === state) transports.delete(admission);
  }

  async function prepare(request, kind, target) {
    if (closed || target.destroyed || pending.size >= maxPendingPreparations) return null;
    const lifetime = new AbortController();
    const stopped = Promise.withResolvers();
    const stop = () => { lifetime.abort(); stopped.resolve(null); };
    pending.add(stop);
    target.once('close', stop);
    const deadline = performance.now() + preparationBudgetMs;
    const timeout = setTimeout(stop, preparationBudgetMs).unref();
    try {
      const permit = await Promise.race([selection.prepare(request, kind, lifetime.signal), stopped.promise]);
      if (performance.now() < deadline) return permit;
      stop();
      return null;
    } finally {
      clearTimeout(timeout);
      target.off('close', stop);
      pending.delete(stop);
    }
  }

  async function validate(request, response) {
    const permit = await prepare(request, 'validate', response);
    const binding = selection.bindingOf(permit);
    const fence = () => current(binding);
    if (!fence() || response.destroyed || response.socket?.destroyed) {
      return respondToBoardCallValidation({ response, permit: null, fence });
    }
    const { admission } = binding;
    const state = track(admission);
    if (state.validation) {
      response.writeHead(429, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Réessayez dans un instant.');
      return;
    }
    const validation = new AbortController();
    state.validation = validation;
    try { await respondToBoardCallValidation({ response, permit, fence, admissionSignal: validation.signal }); }
    finally {
      state.validation = null;
      clearIfIdle(admission, state);
    }
  }

  async function upgrade(request, socket, head) {
    socket.once('error', () => socket.destroy());
    const permit = await prepare(request, 'upgrade', socket);
    const binding = selection.bindingOf(permit);
    if (!current(binding) || socket.destroyed) return rejectUpgrade(socket, 403);
    const { admission } = binding;
    const state = track(admission);
    if (state.bridge) return rejectUpgrade(socket, 429);
    const entry = { established: false, transport: Object.freeze({}), binding, handle: null };
    const handle = bridge.prepare({ request, socket, head, permit, fence: () => current(binding, !entry.established) });
    entry.handle = handle;
    state.bridge = entry;
    void handle.closed.then(() => {
      if (transports.get(admission) !== state || state.bridge !== entry) return;
      state.bridge = null;
      clearIfIdle(admission, state);
      if (entry.established) {
        try { onEstablishedTransportLost?.(admission, entry.transport); } catch {}
      }
    });
    entry.established = await handle.start();
  }

  function establishedTransportFor(admission) {
    const entry = transports.get(admission)?.bridge;
    return entry?.established && current(entry.binding, false) ? entry.transport : null;
  }

  function fence(admission) {
    const state = transports.get(admission);
    if (!state) return;
    transports.delete(admission);
    state.validation?.abort();
    state.bridge?.handle.close();
  }

  return { validate, upgrade, establishedTransportFor, fence, close() {
    closed = true;
    for (const stop of pending) stop();
    for (const admission of transports.keys()) fence(admission);
  } };
}
