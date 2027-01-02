import { isIP } from 'node:net';
import { RequestError } from './validation.mjs';

export function requireCanonicalOrigin(request, configuredOrigin) {
  const origins = request.headersDistinct.origin;
  if (origins?.length !== 1 || origins[0] !== configuredOrigin) {
    throw new RequestError(403, 'invalid_origin', 'Origine de requête refusée.');
  }
}

/**
 * Une demande portée par un autre pod (pod-relay.mjs) : { client, encrypted }, ce que ce pod-là a vu de la page. Seul le port interne pose cette marque,
 * qu’aucun en-tête reçu de l’extérieur ne peut donner.
 */
export const relayedFrom = Symbol('demande relayée');
export const encryptedOf = request => request[relayedFrom] ? request[relayedFrom].encrypted : Boolean(request.socket.encrypted);

function publicOrigin(value) {
  if (value === undefined || value === '') return null;
  let url;
  try { url = new URL(value); } catch {}
  if (url?.protocol !== 'https:' || (value !== url.origin && value !== `${url.origin}/`)) {
    throw new Error('CANEVIF_PUBLIC_ORIGIN must be an address like https://board.example.com, in lowercase, without a path, without port 443 written, without accents or "?".');
  }
  return url;
}

function ipAddress(value) {
  if (typeof value !== 'string' || value.includes('%')) return null;
  const family = isIP(value);
  if (family === 4) return value;
  if (family !== 6) return null;
  const address = new URL(`http://[${value}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/u.exec(address);
  if (!mapped) return address;
  const high = Number.parseInt(mapped[1], 16);
  const low = Number.parseInt(mapped[2], 16);
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
}

function trustedProxyAddresses(value) {
  if (value === undefined || value === '') return new Set();
  const addresses = value.split(',').map(raw => ipAddress(raw.trim()));
  if (addresses.includes(null)) throw new Error('CANEVIF_TRUSTED_PROXY_IPS needs exact IP addresses, separated by commas: a range like 10.0.0.0/8 is not accepted.');
  return new Set(addresses);
}

function legacyOriginAllowed(request) {
  if (request.headers['sec-fetch-site'] === 'cross-site') return false;
  if (!request.headers.origin) return true;
  try {
    const origin = new URL(request.headers.origin);
    return ['http:', 'https:'].includes(origin.protocol) && origin.host === request.headers.host?.toLowerCase();
  } catch {
    return false;
  }
}

export function createPublicIngress(env) {
  const origin = publicOrigin(env.CANEVIF_PUBLIC_ORIGIN);
  const trustedProxies = trustedProxyAddresses(env.CANEVIF_TRUSTED_PROXY_IPS);

  function allowsHost(request) {
    if (!origin) return true;
    const hosts = request.headersDistinct.host;
    return hosts?.length === 1 && hosts[0].toLowerCase() === origin.host;
  }

  function allowsOrigin(request) {
    if (!origin) return legacyOriginAllowed(request);
    if (!allowsHost(request)) return false;
    const site = request.headersDistinct['sec-fetch-site'];
    if (site && (site.length !== 1 || !['same-origin', 'none'].includes(site[0]))) return false;
    const supplied = request.headersDistinct.origin;
    return !supplied || (supplied.length === 1 && supplied[0] === origin.origin);
  }

  function allowsLoopback(request) {
    if (request[relayedFrom]) return false;
    const hosts = request.headersDistinct.host;
    const peer = ipAddress(request.socket.remoteAddress);
    return (peer === '127.0.0.1' || peer === '::1') && hosts?.length === 1
      && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/iu.test(hosts[0]);
  }

  function clientAddress(request) {
    if (request[relayedFrom]) return request[relayedFrom].client;
    const peer = ipAddress(request.socket.remoteAddress) ?? 'unknown';
    if (!trustedProxies.has(peer)) return peer;
    const headers = request.headersDistinct;
    const forwarded = headers['x-forwarded-for'];
    if (forwarded?.length !== 1 || headers.forwarded || headers['x-real-ip']) return peer;
    return ipAddress(forwarded[0]) ?? peer;
  }

  return { host: origin?.host, allowsHost, allowsOrigin, allowsLoopback, clientAddress };
}
