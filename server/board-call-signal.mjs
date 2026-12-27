import { sessionCookieName } from './auth.mjs';
import { createPublicIngress } from './public-ingress.mjs';

const routes = new Map([
  ['/signal/rtc', { kind: 'upgrade', version: 'v0', path: '/rtc' }],
  ['/signal/rtc/validate', { kind: 'validate', version: 'v0', path: '/rtc/validate' }],
  ['/signal/rtc/v1', { kind: 'upgrade', version: 'v1', path: '/rtc/v1' }],
  ['/signal/rtc/v1/validate', { kind: 'validate', version: 'v1', path: '/rtc/v1/validate' }],
]);
const queryKeys = {
  v0: new Set(['access_token', 'reconnect', 'sid', 'auto_subscribe', 'sdk', 'version', 'protocol', 'client_protocol',
    'device_model', 'os', 'os_version', 'browser', 'browser_version', 'adaptive_stream', 'disable_ice_lite',
    'subscriber_allow_pause', 'reconnect_reason', 'network', 'last_pong_timestamp']),
  v1: new Set(['access_token', 'join_request']),
};
const maxTargetLength = 32 * 1024;

export function boardCallSignalRoute(target) {
  return typeof target === 'string' ? routes.get(target.split('?', 1)[0])?.kind : undefined;
}

function configuredOrigin(input, protocols, name) {
  let url;
  try { url = new URL(input); } catch {}
  if (!url || !protocols.includes(url.protocol) || (input !== url.origin && input !== `${url.origin}/`)) {
    throw new TypeError(`Invalid ${name} configuration.`);
  }
  return url;
}

function single(values) {
  return Array.isArray(values) && values.length === 1 && typeof values[0] === 'string' ? values[0] : undefined;
}

function trustedBrowserRequest(request, kind, origin, ingress) {
  const headers = request?.headersDistinct;
  if (!headers || !single(headers.host) || !ingress.allowsHost(request) || headers.authorization !== undefined) return false;
  const cookie = single(headers.cookie);
  if (!cookie || cookie.split(';').filter(part => part.trim().startsWith(`${sessionCookieName(origin.startsWith('https:'))}=`)).length !== 1) return false;
  const supplied = single(headers.origin);
  if (headers.origin !== undefined && supplied !== origin) return false;
  const site = single(headers['sec-fetch-site']);
  if (headers['sec-fetch-site'] !== undefined && site !== 'same-origin') return false;
  if (kind === 'upgrade') return supplied === origin && single(headers.upgrade)?.toLowerCase() === 'websocket';
  return headers.upgrade === undefined && (supplied === origin || site === 'same-origin');
}

function signalQuery(raw, version) {
  const query = new URLSearchParams();
  const allowed = queryKeys[version];
  for (const pair of raw.split('&')) {
    const equals = pair.indexOf('=');
    if (equals < 1) return null;
    const key = pair.slice(0, equals);
    if (!allowed.has(key) || query.has(key)) return null;
    let value;
    try { value = decodeURIComponent(pair.slice(equals + 1).replaceAll('+', ' ')); } catch { return null; }
    if (!value || /[\u0000-\u001f\u007f]/u.test(value)) return null;
    query.set(key, value);
  }
  if (!/^[\x21-\x7e]+$/u.test(query.get('access_token') ?? '')) return null;
  if (version === 'v1' && !/^[A-Za-z0-9_-]+={0,2}$/u.test(query.get('join_request') ?? '')) return null;
  if (query.has('reconnect') && query.get('reconnect') !== '1') return null;
  if (query.has('sid') && !query.has('reconnect')) return null;
  // Heure du dernier signe du relais, en millisecondes : la page demande à la reprise ce qu’elle a manqué depuis.
  if (query.has('last_pong_timestamp') && !(query.has('reconnect') && /^\d{1,19}$/u.test(query.get('last_pong_timestamp')))) return null;
  return query;
}

const hasIdentifier = value => typeof value === 'string' && value.length > 0;

/**
 * verifyMediaToken returns the cryptographically verified roomName, mediaIdentity and UTC-ms expiresAt.
 * resolveAdmission rechecks the authenticated session, its current rights and the live admission. It returns
 * { admission, roomName } with the stable registry object from the server's current generation for that room. Its final
 * check of the registry must follow any asynchronous work needed to authenticate the session.
 * The transport must call stillAuthorized after asynchronous work and before accepting an upgrade or returning validation.
 */
export function createBoardCallSignal({ publicOrigin, relayOrigin, verifyMediaToken, resolveAdmission }) {
  const origin = configuredOrigin(publicOrigin, ['https:'], 'public signal origin');
  const relay = configuredOrigin(relayOrigin, ['http:', 'https:'], 'private signal relay');
  const ingress = createPublicIngress({ CANEVIF_PUBLIC_ORIGIN: origin.origin });
  if (typeof verifyMediaToken !== 'function' || typeof resolveAdmission !== 'function') {
    throw new TypeError('Signal authorization needs a verifier and a current admission resolver.');
  }
  const bindings = new WeakMap();

  async function prepare(request, kind, signal) {
    const target = request?.url;
    if (signal?.aborted || request?.method !== 'GET' || typeof target !== 'string' || target.length > maxTargetLength || target.includes('#')) return null;
    const separator = target.indexOf('?');
    if (separator < 0) return null;
    const route = routes.get(target.slice(0, separator));
    if (!route || route.kind !== kind || !trustedBrowserRequest(request, kind, origin.origin, ingress)) return null;
    const query = signalQuery(target.slice(separator + 1), route.version);
    if (!query) return null;

    let scope;
    try {
      const verified = await verifyMediaToken(query.get('access_token'));
      if (!verified || signal?.aborted) return null;
      const { roomName, mediaIdentity, expiresAt } = verified;
      if (![roomName, mediaIdentity].every(hasIdentifier) || !Number.isSafeInteger(expiresAt)) return null;
      scope = Object.freeze({ roomName, mediaIdentity, expiresAt });
    } catch { return null; }

    async function currentAdmission() {
      if (signal?.aborted || scope.expiresAt <= Date.now()) return null;
      try {
        const resolved = await resolveAdmission(request, scope);
        const admission = resolved?.admission;
        if (signal?.aborted || scope.expiresAt <= Date.now() || resolved?.roomName !== scope.roomName || !hasIdentifier(admission?.generation)
          || admission.mediaIdentity !== scope.mediaIdentity || !hasIdentifier(admission.accountId) || !hasIdentifier(admission.sessionId)
          || typeof admission.socket !== 'object' || admission.socket === null) return null;
        return admission;
      } catch { return null; }
    }

    const admission = await currentAdmission();
    if (!admission) return null;
    const stillAuthorized = async () => (await currentAdmission()) === admission;
    let forwarded = false;
    const permit = Object.freeze({ kind, version: route.version, async forward(send) {
      if (forwarded || typeof send !== 'function') return null;
      forwarded = true;
      if (!await stillAuthorized()) return null;
      const destination = new URL(relay);
      if (kind === 'upgrade') destination.protocol = relay.protocol === 'https:' ? 'wss:' : 'ws:';
      destination.pathname = route.path;
      destination.search = query.toString();
      try { return await send(destination, stillAuthorized); }
      catch { throw new Error('Signal relay forwarding failed.'); }
    } });
    bindings.set(permit, Object.freeze({ admission, scope }));
    return permit;
  }

  return { prepare, bindingOf: permit => bindings.get(permit) };
}
