import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readlinkSync, readSync } from 'node:fs';
import { createBoardCallMediaTokens } from './board-call-media-tokens.mjs';
import { createBoardCallRelayControl } from './board-call-relay-control.mjs';
import { createBoardCallRelayLifecycle } from './board-call-relay-lifecycle.mjs';
import { createBoardCallSupervisorClient, isRelayIdentity } from './board-call-supervisor-client.mjs';

const relayOrigin = 'http://media:7880';
const secrets = '/run/secrets/canevif-call-group';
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

function readPair(readSecret, directory) {
  const issuer = readSecret(`${directory}/api-key`);
  const secret = readSecret(`${directory}/api-secret`);
  return typeof issuer === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(issuer)
    && typeof secret === 'string' && /^[A-Za-z0-9_-]{32,128}$/u.test(secret) ? { issuer, secret } : null;
}

function readMountedPair() {
  let snapshot;
  try {
    snapshot = readlinkSync(`${secrets}/..data`);
  } catch (error) {
    if (error.code !== 'ENOENT') return null;
  }
  if (snapshot !== undefined) {
    return /^\.\.[0-9][A-Za-z0-9_.-]{1,120}$/u.test(snapshot) ? readPair(readMountedSecret, `${secrets}/${snapshot}`) : null;
  }
  const first = readPair(readMountedSecret, secrets);
  const second = readPair(readMountedSecret, secrets);
  return first && second && first.issuer === second.issuer && first.secret === second.secret ? first : null;
}

/** `settings` : ce que l’exploitation doit corriger ; remplacer le pod n’y changerait rien. */
function unavailableRuntime(settings) {
  return {
    settings,
    adapter: { groupRelay: { available: () => false, open: () => null, isOpen: () => false, cutoff: async () => false } },
    blocksPrivateRound: true,
    onUnavailable() {},
    async close() { return true; },
  };
}

function createIncarnation(id, { issuer, secret }, { holderId, supervisor, createControl, onFenced }) {
  const lifetime = new AbortController();
  const relayInstance = Object.freeze({ id });
  const control = createControl({ relayInstance, relayOrigin, issuer, secret, instanceSignal: lifetime.signal });
  const tokens = createBoardCallMediaTokens({ issuer, secret });
  const probeRoom = Object.freeze({ relayInstanceId: id, roomName: randomUUID() });
  const handles = new Map();
  let leaseUntil;
  let stop;
  let stopped = false;
  const available = () => !lifetime.signal.aborted && performance.now() < leaseUntil;

  async function probeAndRenew() {
    if (lifetime.signal.aborted || leaseUntil !== undefined && !available()) return false;
    if (await control.inspectRoom(probeRoom) !== 'absent' || lifetime.signal.aborted) return false;
    const started = performance.now();
    if (leaseUntil !== undefined && started >= leaseUntil) return false;
    if (await supervisor.lease(id, holderId) !== true || lifetime.signal.aborted) return false;
    const renewedUntil = started + leaseDurationMs;
    if (performance.now() >= Math.min(leaseUntil ?? Infinity, renewedUntil)) return false;
    leaseUntil = renewedUntil;
    return true;
  }

  async function stopRelay(deadline) {
    if (!lifetime.signal.aborted) {
      lifetime.abort();
      onFenced();
    }
    if (performance.now() >= deadline) return false;
    if (stopped) return true;
    if (!stop || deadline < stop.deadline) {
      const request = { deadline, result: null };
      request.result = Promise.resolve().then(() => supervisor.stop(id, deadline))
        .then(confirmed => {
          if (confirmed === true && performance.now() < deadline) {
            stopped = true;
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
    return target.relayInstanceId === id ? stopRelay(deadline) : false;
  } });
  async function confirmRoom(handle, operation) {
    const confirmed = await operation;
    if (confirmed && handles.get(handle.boardId) === handle) handles.delete(handle.boardId);
    return confirmed;
  }
  const groupRelay = {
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
    groupRelay, tokens, available, probeAndRenew, stopRelay,
    abort: () => lifetime.abort(),
    get stopped() { return stopped; },
    async confirmGroupCutoff({ boardId, generation, mediaIdentity }) {
      const handle = handles.get(boardId);
      return Boolean(handle?.generation === generation && groupRelay.isOpen(handle)
        && await control.cutoffParticipant({ ...handle, mediaIdentity }) && groupRelay.isOpen(handle));
    },
    async setScreenSources({ relayHandle, admission }, sharing) {
      if (handles.get(relayHandle.boardId) !== relayHandle || admission.generation !== relayHandle.generation
        || !groupRelay.isOpen(relayHandle)) return false;
      const confirmed = await control.setParticipantScreenSources({ ...relayHandle, mediaIdentity: admission.mediaIdentity }, sharing);
      return confirmed && groupRelay.isOpen(relayHandle);
    },
  };
}

/**
 * Rien ne relance le relais avec ce conteneur : il garde la clé qui a signé les entrées d’hier, et une personne retirée depuis pourrait revenir avec la
 * sienne. Un pod neuf repart sans elles. La sonde n’en dit rien : le pod sert toujours les tableaux.
 */
export const callsLost = env => `Canevif : appels de groupe indisponibles ; les tableaux, eux, fonctionnent. S’ils ne reviennent pas en une minute, vérifier que les Secrets canevif-appels et canevif-relais portent la même clé, puis remplacer le pod : kubectl delete pod ${/^[a-z0-9.-]{1,253}$/u.test(env.HOSTNAME ?? '') ? env.HOSTNAME : '<nom du pod>'}`; // hors traduction : journal, lu par l’exploitation

export async function startBoardCallGroup(env = process.env, {
  readSecret, supervisor = createBoardCallSupervisorClient(), createControl = createBoardCallRelayControl,
} = {}) {
  const mode = env.CANEVIF_BOARD_GROUP_CALLS;
  if (mode === undefined || mode === '0') return undefined;
  if (mode !== '1' || env.CANEVIF_BOARD_CALLS !== '1' || env.CANEVIF_SECURE_COOKIES !== '1'
    || !canonicalHttps(env.CANEVIF_PUBLIC_ORIGIN)) return unavailableRuntime('Canevif : les appels de groupe demandent CANEVIF_BOARD_GROUP_CALLS=1, CANEVIF_BOARD_CALLS=1, CANEVIF_SECURE_COOKIES=1 et CANEVIF_PUBLIC_ORIGIN en https://. Les tableaux, eux, fonctionnent.'); // hors traduction : journal

  const usedIds = new Set();
  const usedIssuers = new Set();
  const usedKeys = new Set();
  const owners = new WeakMap();
  const holderId = randomUUID();
  let current;
  let preparing;
  let probing = false;
  let paired = false;
  let closing = false;
  let onUnavailable;
  let onAvailable;

  function notify(handler) {
    try { handler?.(); }
    catch { console.error('Canevif group calls: availability notification failed'); }
  }

  async function prepareNext() {
    try {
      const pair = readSecret ? readPair(readSecret, secrets) : readMountedPair();
      paired ||= Boolean(pair);
      if (!pair || closing) return false;
      const keyHash = createHash('sha256').update(pair.secret).digest('hex');
      if (usedIssuers.has(pair.issuer) || usedKeys.has(keyHash)) return false;
      const observed = await supervisor.instance();
      if (closing || observed?.state !== 'running' || !isRelayIdentity(observed.id) || usedIds.has(observed.id)) return false;
      const candidate = createIncarnation(observed.id, pair, { holderId, supervisor, createControl,
        onFenced() { if (current === candidate) notify(onUnavailable); },
      });
      preparing = candidate;
      if (!await candidate.probeAndRenew() || closing) return false;
      const previous = current;
      if (previous) {
        const verified = await supervisor.instance();
        if (verified?.state !== 'running' || verified.id !== observed.id) return false;
      }
      if (closing || !candidate.available()) return false;
      usedIds.add(observed.id);
      usedIssuers.add(pair.issuer);
      usedKeys.add(keyHash);
      current = candidate;
      if (previous) notify(onAvailable);
      return true;
    } catch { return false; }
    finally {
      if (preparing !== current) preparing?.abort();
      preparing = undefined;
    }
  }

  if (!await prepareNext()) return unavailableRuntime(paired ? undefined : 'Canevif : le Secret des appels de groupe (api-key, api-secret) manque ou n’a pas la bonne forme. Les tableaux, eux, fonctionnent.'); // hors traduction : journal

  const timer = setInterval(async () => {
    if (probing || closing) return;
    probing = true;
    const scope = current;
    try {
      if (scope.stopped) await prepareNext();
      else if (!await scope.probeAndRenew() && !closing) await scope.stopRelay(performance.now() + cutoffBudgetMs);
    } catch {
      if (!closing) await scope.stopRelay(performance.now() + cutoffBudgetMs);
    } finally { probing = false; }
  }, probeIntervalMs);
  timer.unref?.();

  async function useToken(method, input) {
    const scope = current;
    if (!scope.available()) return null;
    const result = await scope.tokens[method](input);
    return scope === current && scope.available() ? result : null;
  }
  const groupRelay = {
    available: () => current.available(),
    open(target) {
      const handle = current.groupRelay.open(target);
      if (handle) owners.set(handle, current.groupRelay);
      return handle;
    },
    isOpen: handle => current.groupRelay.isOpen(handle),
    cutoff: handle => owners.get(handle)?.cutoff(handle) ?? Promise.resolve(false),
    verifyStop: (handle, deadline) => owners.get(handle)?.verifyStop(handle, deadline) ?? Promise.resolve(false),
    reconcile: (handle, deadline) => owners.get(handle)?.reconcile(handle, deadline) ?? Promise.resolve(false),
  };
  return {
    adapter: {
      groupRelay,
      signal: { relayOrigin, tokens: {
        issueParticipant: parameters => useToken('issueParticipant', parameters),
        verifyParticipant: token => useToken('verifyParticipant', token),
      } },
      confirmGroupCutoff: target => current.confirmGroupCutoff(target),
      setScreenSources: (target, sharing) => current.setScreenSources(target, sharing),
    },
    get blocksPrivateRound() { return !current.available() && !current.stopped; },
    onUnavailable(handler) { onUnavailable = handler; },
    onAvailable(handler) { onAvailable = handler; },
    close() {
      closing = true;
      clearInterval(timer);
      preparing?.abort();
      return current.stopRelay(performance.now() + cutoffBudgetMs);
    },
  };
}
