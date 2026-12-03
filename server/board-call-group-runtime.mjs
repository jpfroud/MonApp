import { randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { createBoardCallMediaTokens } from './board-call-media-tokens.mjs';
import { createBoardCallRelayControl } from './board-call-relay-control.mjs';
import { createBoardCallRelayLifecycle } from './board-call-relay-lifecycle.mjs';
import { createBoardCallSupervisorClient, isRelayIdentity } from './board-call-supervisor-client.mjs';

const relayOrigin = 'http://media:7880';
const secrets = '/run/secrets/monapp-call-group';
const probeIntervalMs = 500;
const leaseDurationMs = 3_000;
const cutoffBudgetMs = 5_000;

function readMountedSecret(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const buffer = Buffer.alloc(131);
    const info = fstatSync(fd);
    if (!info.isFile() || info.size >= buffer.length) return null;
    const bytes = readSync(fd, buffer, 0, buffer.length);
    if (bytes !== info.size) return null;
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytes)).replace(/\r?\n$/u, '');
  } finally { closeSync(fd); }
}

function canonicalHttps(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (value === url.origin || value === `${url.origin}/`);
  } catch { return false; }
}

function unavailableRuntime() {
  return {
    adapter: { groupRelay: { available: () => false, open: () => null, isOpen: () => false, cutoff: async () => false } },
    blocksPrivateRound: true,
    onUnavailable() {},
    async close() { return true; },
  };
}

export async function startBoardCallGroup(env = process.env, {
  readSecret = readMountedSecret, supervisor = createBoardCallSupervisorClient(), createControl = createBoardCallRelayControl,
} = {}) {
  const mode = env.MONAPP_BOARD_GROUP_CALLS;
  if (mode === undefined || mode === '0') return undefined;
  if (mode !== '1' || env.MONAPP_BOARD_CALLS !== '1' || env.MONAPP_SECURE_COOKIES !== '1'
    || !canonicalHttps(env.MONAPP_PUBLIC_ORIGIN)) return unavailableRuntime();

  const lifetime = new AbortController();
  const holderId = randomUUID();
  try {
    const issuer = readSecret(`${secrets}/api-key`);
    const secret = readSecret(`${secrets}/api-secret`);
    if (typeof issuer !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(issuer)
      || typeof secret !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/u.test(secret)) return unavailableRuntime();
    const observed = await supervisor.instance();
    if (observed?.state !== 'running' || !isRelayIdentity(observed.id)) return unavailableRuntime();
    const relayInstance = Object.freeze({ id: observed.id });
    const control = createControl({ relayInstance, relayOrigin, issuer, secret, instanceSignal: lifetime.signal });
    const tokens = createBoardCallMediaTokens({ issuer, secret });
    const probeRoom = Object.freeze({ relayInstanceId: relayInstance.id, roomName: randomUUID() });
    let leaseUntil;
    const available = () => !lifetime.signal.aborted && performance.now() < leaseUntil;
    async function probeAndRenew() {
      if (leaseUntil !== undefined && !available()) return false;
      if (await control.inspectRoom(probeRoom) !== 'absent' || lifetime.signal.aborted) return false;
      const started = performance.now();
      if (leaseUntil !== undefined && started >= leaseUntil) return false;
      if (await supervisor.lease(relayInstance.id, holderId) !== true || lifetime.signal.aborted) return false;
      const renewedUntil = started + leaseDurationMs;
      if (performance.now() >= Math.min(leaseUntil ?? Infinity, renewedUntil)) return false;
      leaseUntil = renewedUntil;
      return true;
    }
    if (!await probeAndRenew()) return unavailableRuntime();

    const handles = new Map();
    let timer;
    let probing = false;
    let notifying;
    let stop;
    let stopped = false;
    let closing = false;

    function fence() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      try { notifying?.(); }
      catch { console.error('MonApp group calls: availability notification failed'); }
    }

    async function stopRelay(deadline) {
      fence();
      if (performance.now() >= deadline) return false;
      if (stopped) return true;
      if (!stop || deadline < stop.deadline) {
        const request = { deadline, result: null };
        request.result = Promise.resolve().then(() => supervisor.stop(relayInstance.id, deadline))
          .then(confirmed => {
            if (confirmed === true && performance.now() < deadline) {
              stopped = true;
              clearInterval(timer);
              handles.clear();
            }
            return stopped;
          }, () => false)
          .finally(() => { if (stop === request) stop = undefined; });
        stop = request;
      }
      return await stop.result && performance.now() < deadline;
    }

    const lifecycle = createBoardCallRelayLifecycle({ ...control, verifyRelayStopped(target, deadline) {
      return target.relayInstanceId === relayInstance.id ? stopRelay(deadline) : false;
    } });

    timer = setInterval(async () => {
      if (probing || stopped || closing) return;
      probing = true;
      try {
        // A fenced relay cannot renew its lease, but its exact stop can still be confirmed.
        const mustStop = lifetime.signal.aborted || !await probeAndRenew();
        if (mustStop && !closing) await stopRelay(performance.now() + cutoffBudgetMs);
      } catch {
        if (!closing && !lifetime.signal.aborted) await stopRelay(performance.now() + cutoffBudgetMs);
      } finally { probing = false; }
    }, probeIntervalMs);
    timer.unref?.();

    async function confirmRoom(handle, operation) {
      const confirmed = await operation;
      if (confirmed && handles.get(handle.boardId) === handle) handles.delete(handle.boardId);
      return confirmed;
    }

    const groupRelay = {
      available,
      open(target) {
        if (!available()) return null;
        const handle = lifecycle.open({ ...target, relayInstance });
        if (handle) handles.set(handle.boardId, handle);
        return handle;
      },
      isOpen: handle => available() && lifecycle.isOpen(handle),
      cutoff: handle => confirmRoom(handle, lifecycle.cutoff(handle)),
      verifyStop: (handle, deadline) => confirmRoom(handle, lifecycle.verifyStop(handle, deadline)),
      reconcile: (handle, deadline) => confirmRoom(handle, lifecycle.reconcile(handle, deadline)),
    };

    return {
      adapter: {
        groupRelay,
        signal: { relayOrigin, tokens },
        async confirmGroupCutoff({ boardId, generation, mediaIdentity }) {
          const handle = handles.get(boardId);
          return Boolean(handle?.generation === generation && groupRelay.isOpen(handle)
            && await control.cutoffParticipant({ ...handle, mediaIdentity }));
        },
        async setScreenSources({ relayHandle, admission }, sharing) {
          if (handles.get(relayHandle.boardId) !== relayHandle || admission.generation !== relayHandle.generation
            || !groupRelay.isOpen(relayHandle)) return false;
          const confirmed = await control.setParticipantScreenSources({ ...relayHandle, mediaIdentity: admission.mediaIdentity }, sharing);
          return confirmed && groupRelay.isOpen(relayHandle);
        },
      },
      get blocksPrivateRound() { return !available() && !stopped; },
      onUnavailable(handler) { notifying = handler; },
      close() {
        closing = true;
        clearInterval(timer);
        return stopRelay(performance.now() + cutoffBudgetMs);
      },
    };
  } catch {
    lifetime.abort();
    return unavailableRuntime();
  }
}
