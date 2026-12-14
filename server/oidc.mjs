import { createHash, randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import * as client from 'openid-client';
import { RequestError } from './validation.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from './organization-sso-proof.mjs';

export const oidcCallbackPath = '/api/auth/oidc/callback';
const flowCookieName = '__Host-monapp-oidc';
const flowLifetime = 5 * 60 * 1000;
const maxPending = 1024;
const verificationClockToleranceSeconds = 30;
const opaquePattern = /^[A-Za-z0-9_-]{43}$/;
const random = () => randomBytes(32).toString('base64url');
const digest = (token) => createHash('sha256').update(token).digest('hex');
const unavailable = () => new RequestError(503, 'oidc_unavailable', 'La connexion au fournisseur est indisponible.');
const verificationUnavailable = () => new RequestError(403, 'oidc_verification_unavailable', 'La vérification de votre identité d’organisation n’a pas pu être confirmée.');
const failureLocation = '/?oidc=error';

function secureUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('OIDC requires HTTPS URLs'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('OIDC requires HTTPS URLs');
  return url;
}

function externalSecretPath(path) {
  if (!isAbsolute(path) || path.startsWith('//') || (process.platform === 'win32' && !/^[a-z]:[\\/]/iu.test(path))) return false;
  const fromApp = relative(resolve(import.meta.dirname, '..'), path);
  return isAbsolute(fromApp) || fromApp.startsWith('..' + sep);
}

function mountedClientSecret(path) {
  try {
    if (!externalSecretPath(path)) throw new Error();
    // Kubernetes projects the key through ..data. Pin its target for this startup.
    const target = realpathSync.native(path);
    if (!externalSecretPath(target)) throw new Error();
    const fd = openSync(target, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW | constants.O_NOCTTY);
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || !info.size || info.size > 4096) throw new Error();
      const buffer = Buffer.alloc(info.size);
      if (readSync(fd, buffer) !== info.size || fstatSync(fd).size !== info.size) throw new Error();
      const value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer).replace(/\r?\n$/u, '');
      if (!value || value.trim() !== value || /[\p{Cc}\u2028\u2029\ufeff]/u.test(value)) throw new Error();
      return value;
    } finally { closeSync(fd); }
  } catch {
    throw new Error('OIDC client secret file is invalid or unreadable');
  }
}

export function oidcOptions(env, secureCookies, test) {
  const { MONAPP_OIDC_ISSUER: issuer, MONAPP_OIDC_CLIENT_ID: clientId, MONAPP_PUBLIC_ORIGIN: origin,
    MONAPP_OIDC_CLIENT_SECRET: directSecret, MONAPP_OIDC_CLIENT_SECRET_FILE: secretFile } = env;
  if (issuer === undefined && clientId === undefined && directSecret === undefined && secretFile === undefined && !test) return null;
  if (directSecret !== undefined && secretFile !== undefined) throw new Error('OIDC requires only one client secret source');
  if (!issuer || !clientId || (!directSecret && secretFile === undefined) || !origin || !secureCookies) {
    throw new Error('OIDC requires issuer, client ID, client secret, HTTPS public origin and secure cookies');
  }
  const issuerUrl = secureUrl(issuer);
  const publicOrigin = secureUrl(origin);
  if (issuerUrl.pathname.includes('/.well-known/') || publicOrigin.pathname !== '/') {
    throw new Error('OIDC requires the issuer identifier and an origin without a path');
  }
  if (test && (process.env.NODE_ENV !== 'test' || issuerUrl.hostname !== '127.0.0.1' || publicOrigin.hostname !== '127.0.0.1'
    || typeof test.fetch !== 'function' || (test.now !== undefined && typeof test.now !== 'function'))) {
    throw new Error('OIDC test transport requires isolated loopback test configuration');
  }
  const secret = secretFile === undefined ? directSecret : mountedClientSecret(secretFile);
  return {
    issuer, issuerUrl, publicOrigin, clientId, secret,
    fetch: test?.fetch ?? fetch, now: test?.now ?? Date.now,
  };
}

function incomingCookie(request) {
  const values = request.headers.cookie?.split(';').map((part) => part.trim())
    .filter((part) => part.startsWith(`${flowCookieName}=`));
  const token = values?.length === 1 ? values[0].slice(flowCookieName.length + 1) : '';
  return opaquePattern.test(token) ? token : null;
}

function flowCookie(token, age) {
  return `${flowCookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
}

export function createOidc(config, auth, store) {
  if (!config) return { enabled: false, cancel() {}, endSessions() {} };
  const pending = new Map();
  const profileFingerprint = organizationSsoProfileFingerprint({
    publicOrigin: config.publicOrigin.origin, issuer: config.issuer, clientId: config.clientId,
  });
  const redirectUri = new URL(oidcCallbackPath, config.publicOrigin);
  let provider;

  function expectedHost(request) {
    return request.headers.host?.toLowerCase() === config.publicOrigin.host;
  }

  function ownOrigin(request) {
    return expectedHost(request) && (!request.headers.origin || request.headers.origin === config.publicOrigin.origin);
  }

  function trustedEndpoint(value) {
    const url = new URL(value);
    if (url.origin !== config.issuerUrl.origin || url.username || url.password || url.hash) {
      throw new Error('Untrusted OIDC endpoint');
    }
  }

  function discovery() {
    if (!provider) {
      provider = (async () => {
        const resolved = await client.discovery(
          config.issuerUrl,
          config.clientId,
          { id_token_signed_response_alg: 'RS256' },
          client.ClientSecretBasic(config.secret),
          {
            timeout: 5,
            execute: [client.enableNonRepudiationChecks],
            [client.customFetch]: (url, options) => {
              trustedEndpoint(url);
              return config.fetch(url, { ...options, redirect: 'error' });
            },
          },
        );
        const metadata = resolved.serverMetadata();
        if (metadata.issuer !== config.issuer || !metadata.supportsPKCE('S256')) throw new Error('OIDC issuer or PKCE mismatch');
        for (const endpoint of [metadata.authorization_endpoint, metadata.token_endpoint, metadata.jwks_uri]) trustedEndpoint(endpoint);
        return resolved;
      })().catch(() => {
        provider = undefined;
        throw unavailable();
      });
    }
    return provider;
  }

  function forget(request) {
    const value = incomingCookie(request);
    if (value) pending.delete(digest(value));
    return Boolean(value);
  }

  function clearCookie(response) { response.appendHeader('Set-Cookie', flowCookie('', 0)); }

  function activeSession(session) {
    return store.sessionInfo(session.hash)?.user.id === session.user.id;
  }

  function linkSessionRequired() {
    return new RequestError(401, 'unauthorized', 'Connecte-toi pour continuer.');
  }

  function verificationSession(request) {
    const session = auth.requireSession(request);
    const pins = request.headersDistinct['x-monapp-account'];
    if (pins?.length !== 1 || pins[0] !== session.user.id) throw verificationUnavailable();
    return session;
  }

  function requireSignedOut(request) {
    if (auth.readSession(request)) throw new RequestError(409, 'oidc_already_signed_in', 'Déconnecte-toi avant de changer de mode de connexion.');
  }

  return {
    enabled: true,
    verificationOwner({ userId, sessionHash, expiresAt }) {
      const required = { status: 'verification-required', freshUntil: null };
      const proof = store.sessionOidcProof(userId, sessionHash);
      if (!profileFingerprint || proof?.issuer !== config.issuer || proof.profileFingerprint !== profileFingerprint) return required;
      const subjectFingerprint = organizationSsoSubjectFingerprint(config.issuer, store.oidcSubject(config.issuer, userId));
      if (!subjectFingerprint || proof.subjectFingerprint !== subjectFingerprint) return required;
      const { authTime, verifiedAt } = proof;
      const time = config.now();
      if (!Number.isSafeInteger(authTime) || authTime < 0 || !Number.isSafeInteger(verifiedAt) || verifiedAt < 0 || verifiedAt > time
        || authTime > Math.floor(verifiedAt / 1000) + verificationClockToleranceSeconds) return required;
      const freshUntil = Math.min(Math.min(authTime * 1000, verifiedAt) + flowLifetime, expiresAt);
      return freshUntil > time
        ? { status: 'fresh', freshUntil: new Date(freshUntil).toISOString() }
        : { status: 'expired', freshUntil: null };
    },
    isLinked(request) {
      const session = auth.readSession(request);
      return Boolean(session && store.oidcLinked(config.issuer, session.user.id));
    },
    cancel(request, response) {
      if (forget(request)) clearCookie(response);
    },
    endSessions(hashes) {
      if (!hashes.length) return;
      const ended = new Set(hashes);
      for (const [key, entry] of pending) if (entry.session && ended.has(entry.session.hash)) pending.delete(key);
    },
    async start(request, response, mode, password) {
      if (!ownOrigin(request)) throw new RequestError(403, 'invalid_origin', 'Origine de requête refusée.');
      auth.throttleOidc(request);
      let session = null;
      let subject = null;
      if (mode === 'link') {
        session = await auth.confirmPassword(request, password);
        if (store.oidcLinked(config.issuer, session.user.id)) {
          throw new RequestError(409, 'oidc_already_linked', 'Une identité de ce fournisseur est déjà associée à ce compte.');
        }
      } else if (mode === 'verify') {
        session = verificationSession(request);
        subject = store.oidcSubject(config.issuer, session.user.id);
        if (!subject) throw verificationUnavailable();
      } else requireSignedOut(request);
      const configured = await discovery();
      const verifier = client.randomPKCECodeVerifier();
      const challenge = await client.calculatePKCECodeChallenge(verifier);
      if (session && !activeSession(session)) throw linkSessionRequired();
      if (mode === 'verify' && store.oidcSubject(config.issuer, session.user.id) !== subject) throw verificationUnavailable();
      if (!session) requireSignedOut(request);

      const time = config.now();
      for (const [key, entry] of pending) if (entry.expiresAt <= time) pending.delete(key);
      forget(request);
      if (pending.size >= maxPending) throw new RequestError(429, 'rate_limited', 'Trop de connexions sont en cours. Réessaie plus tard.');
      const state = random();
      const nonce = random();
      const handle = random();
      const authorization = client.buildAuthorizationUrl(configured, {
        redirect_uri: redirectUri.href, response_type: 'code', response_mode: 'query', scope: 'openid',
        code_challenge: challenge, code_challenge_method: 'S256', state, nonce,
        ...(session ? { prompt: 'login', max_age: '0' } : {}),
      });
      pending.set(digest(handle), { mode, state, nonce, verifier, session, subject, startedAt: time, expiresAt: time + flowLifetime, claimed: false });
      response.appendHeader('Set-Cookie', flowCookie(handle, flowLifetime / 1000));
      return { authorizationUrl: authorization.href };
    },
    completeVerification(request, response) {
      const session = verificationSession(request);
      const handle = incomingCookie(request);
      const key = handle ? digest(handle) : null;
      const entry = key && pending.get(key);
      if (entry?.mode !== 'verify' || !entry.proof || entry.expiresAt <= config.now()
        || entry.session.hash !== session.hash || entry.session.user.id !== session.user.id) throw verificationUnavailable();
      pending.delete(key);
      clearCookie(response);
      const rotated = auth.completeOidcVerification(request, response, session, entry.proof);
      if (!rotated) throw verificationUnavailable();
      return rotated;
    },
    async callback(request, response, url) {
      const fail = () => ({ location: failureLocation });
      if (!expectedHost(request) || url.search.length > 8192) return fail();
      const states = url.searchParams.getAll('state');
      const handle = incomingCookie(request);
      if (!handle || states.length !== 1 || !opaquePattern.test(states[0])) return fail();
      const key = digest(handle);
      const entry = pending.get(key);
      if (!entry || entry.claimed || entry.state !== states[0]) return fail();
      entry.claimed = true;
      try {
        if (entry.expiresAt <= config.now()) return fail();
        const codes = url.searchParams.getAll('code');
        if (codes.length !== 1 || !codes[0] || url.searchParams.has('error') || url.searchParams.getAll('iss').length > 1) return fail();
        const configured = await discovery();
        const incoming = new URL(url.search, redirectUri);
        const tokens = await client.authorizationCodeGrant(configured, incoming, {
          pkceCodeVerifier: entry.verifier, expectedNonce: entry.nonce, expectedState: entry.state, idTokenExpected: true,
          ...(entry.session ? { maxAge: 0 } : {}),
        });
        const { iss, sub, aud, azp, auth_time: authTime } = tokens.claims() ?? {};
        const verifiedAt = config.now();
        if (iss !== config.issuer || typeof sub !== 'string' || !/^[\x20-\x7e]{1,255}$/.test(sub)
          || (Array.isArray(aud) && aud.length > 1 && azp !== config.clientId)
          || (azp !== undefined && azp !== config.clientId)
          || pending.get(key) !== entry || entry.expiresAt <= verifiedAt) return fail();

        if (entry.mode === 'verify') {
          const { session, subject, startedAt, expiresAt } = entry;
          const earliest = Math.floor(startedAt / 1000) - verificationClockToleranceSeconds;
          const latest = Math.floor(verifiedAt / 1000) + verificationClockToleranceSeconds;
          if (!Number.isSafeInteger(authTime) || authTime < earliest || authTime > latest
            || sub !== subject || !activeSession(session) || store.oidcSubject(iss, session.user.id) !== subject) return fail();
          const subjectFingerprint = organizationSsoSubjectFingerprint(iss, sub);
          if (!profileFingerprint || !subjectFingerprint) return fail();
          const cookieSession = auth.readSession(request);
          if (cookieSession && cookieSession.hash !== session.hash) return fail();
          // The Lax flow cookie survives this redirect. The Strict session is rotated by the same-origin POST.
          pending.set(key, { mode: 'verify', session, expiresAt, proof: {
            issuer: iss, verifiedAt, authTime, profileFingerprint, subjectFingerprint,
          } });
          return { location: '/?oidc=verify' };
        }
        if (entry.mode === 'link') {
          const { hash, user } = entry.session;
          if (!store.linkOidcIdentity(iss, sub, hash, user.id)) return fail();
          return { location: '/?oidc=linked' };
        }
        if (auth.readSession(request)) return fail();
        const user = store.oidcUser(iss, sub);
        if (!user) return fail();
        const { previous } = auth.startSession(request, response, user, 'oidc', { issuer: iss, verifiedAt });
        return { location: '/', previous };
      } catch {
        return fail();
      } finally {
        if (pending.get(key) === entry) {
          pending.delete(key);
          clearCookie(response);
        }
      }
    },
  };
}
