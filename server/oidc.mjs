import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import * as client from 'openid-client';
import { emailAddress, RequestError } from './validation.mjs';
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

const expiredLogin = () => new RequestError(403, 'oidc_flow_expired', 'Cette connexion a expiré. Recommencez depuis l’écran de connexion.');

function loginProfile(issuer, subject, verifiedAt, claims) {
  let email;
  // Only the verified address can become the account address. A collision still needs local proof.
  if (typeof claims.email === 'string' && !/[\p{Cc}\p{Cf}]/u.test(claims.email)) {
    try { email = emailAddress(claims.email); }
    catch (error) { if (!(error instanceof RequestError)) throw error; }
  }
  const cleanName = typeof claims.name === 'string' ? claims.name.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').trim() : '';
  const name = cleanName && cleanName.length <= 100 ? cleanName : 'Membre de l’organisation';
  return Object.freeze({ issuer, subject, verifiedAt, email, emailVerified: Boolean(email && claims.email_verified === true), name });
}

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
  const automatic = env.MONAPP_OIDC_AUTO_LOGIN;
  if (automatic !== undefined && automatic !== '0' && automatic !== '1') throw new Error('MONAPP_OIDC_AUTO_LOGIN requires 0 or 1');
  const autoLogin = automatic === '1';
  if (!autoLogin && issuer === undefined && clientId === undefined && directSecret === undefined && secretFile === undefined && !test) return null;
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
    issuer, issuerUrl, publicOrigin, clientId, secret, autoLogin,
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

// Private IPC only, after HTTP drain. The supervisor must deliver to a single
// successor or return the same envelope to the source if cutover is aborted.
function rollingTransfer(config, pending) {
  const maxEncodedSize = 4 * 1024 * 1024;
  const gcmTagBytes = 16;
  const incompatible = () => new Error('Invalid or incompatible OIDC handoff');
  let canImport = true;
  let rollback;
  function key() {
    const context = JSON.stringify(['monapp.oidc.handoff.v1', config.issuer, config.clientId,
      new URL(oidcCallbackPath, config.publicOrigin).href, config.autoLogin]);
    return hkdfSync('sha256', config.secret, '', digest(context), 32);
  }
  function handoverProof(source, target) {
    return config ? createHmac('sha256', key()).update(JSON.stringify(['handover', source, target])).digest('hex') : null;
  }
  function exportPending() {
    const packet = { version: 1, sealed: null };
    if (config) {
      const time = config.now();
      const rows = [];
      for (const [hash, entry] of pending) {
        if (entry.claimed || entry.expiresAt <= time) continue;
        const { mode, state, nonce, verifier, session, subject, startedAt, expiresAt,
          identity, accountId, associationId, attempts, proof } = entry;
        rows.push([hash, { mode, state, nonce, verifier, subject, startedAt, expiresAt,
          identity, accountId, associationId, attempts, proof,
          session: session && { hash: session.hash, user: { id: session.user.id } } }]);
      }
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key(), iv, { authTagLength: gcmTagBytes });
      const ciphertext = cipher.update(JSON.stringify(rows), 'utf8');
      packet.sealed = Buffer.concat([iv, ciphertext, cipher.final(), cipher.getAuthTag()]).toString('base64url');
      if (packet.sealed.length > maxEncodedSize) throw incompatible();
      pending.clear();
    }
    canImport = false;
    rollback = digest(JSON.stringify(packet));
    return packet;
  }
  function importPending(packet) {
    try {
      const { version, sealed } = packet;
      if (version !== 1 || Object.keys(packet).length !== 2 || pending.size
        || (config ? typeof sealed !== 'string' || sealed.length > maxEncodedSize : sealed !== null)
        || (!canImport && rollback !== digest(JSON.stringify({ version, sealed })))) throw incompatible();
      if (config) {
        const bytes = Buffer.from(sealed, 'base64url');
        if (bytes.length <= 12 + gcmTagBytes || bytes.toString('base64url') !== sealed) throw incompatible();
        const decipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12), { authTagLength: gcmTagBytes });
        decipher.setAuthTag(bytes.subarray(-gcmTagBytes));
        const rows = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -gcmTagBytes)), decipher.final()]).toString());
        const time = config.now();
        if (!Array.isArray(rows) || rows.length > maxPending || new Map(rows).size !== rows.length) throw incompatible();
        for (const [hash, entry] of rows) {
          if (!/^[a-f0-9]{64}$/.test(hash) || !Number.isSafeInteger(entry.expiresAt)
            || entry.expiresAt > time + flowLifetime || entry.claimed) throw incompatible();
        }
        for (const [hash, entry] of rows) if (entry.expiresAt > time) pending.set(hash, entry);
      }
      closeImport();
    } catch {
      // Do not surface decryption or JSON parser errors to the supervisor.
      throw incompatible();
    }
  }
  function closeImport() {
    canImport = false;
    rollback = undefined;
  }
  return { exportPending, importPending, closeImport, handoverProof };
}

export function createOidc(config, auth, store) {
  const pending = new Map();
  const { closeImport, ...transfer } = rollingTransfer(config, pending);
  if (!config) return { enabled: false, ...transfer, cleanup() {}, cancel() {}, endSessions() {} };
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

  function cleanup(time = config.now()) {
    for (const [key, entry] of pending) if (entry.expiresAt <= time) pending.delete(key);
  }

  const service = {
    enabled: true, cleanup, ...transfer,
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
    async start(request, response, mode, password, challenge) {
      if (!ownOrigin(request)) throw new RequestError(403, 'invalid_origin', 'Origine de requête refusée.');
      auth.throttleOidc(request, { local: mode === 'link' || mode === 'assure' });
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
      const pkceChallenge = await client.calculatePKCECodeChallenge(verifier);
      if (session && !activeSession(session)) throw linkSessionRequired();
      if (mode === 'verify' && store.oidcSubject(config.issuer, session.user.id) !== subject) throw verificationUnavailable();
      if (!session) requireSignedOut(request);

      const time = config.now();
      cleanup(time);
      if (challenge && !challenge.current()) throw expiredLogin();
      forget(request);
      if (pending.size >= maxPending) throw new RequestError(429, 'rate_limited', 'Trop de connexions sont en cours. Réessaie plus tard.');
      const state = random();
      const nonce = random();
      const handle = random();
      const authorization = client.buildAuthorizationUrl(configured, {
        redirect_uri: redirectUri.href, response_type: 'code', response_mode: 'query', scope: config.autoLogin && mode === 'login' ? 'openid email profile' : 'openid',
        code_challenge: pkceChallenge, code_challenge_method: 'S256', state, nonce,
        ...(session || challenge ? { prompt: 'login', max_age: '0' } : {}),
      });
      const expiresAt = challenge?.entry.expiresAt ?? time + flowLifetime;
      closeImport();
      pending.set(digest(handle), { mode, state, nonce, verifier, session, subject, startedAt: time, expiresAt, claimed: false,
        ...(challenge && { identity: challenge.entry.identity, accountId: challenge.accountId }) });
      response.appendHeader('Set-Cookie', flowCookie(handle, Math.ceil((expiresAt - time) / 1000)));
      return { authorizationUrl: authorization.href };
    },
    async finishLogin(request, response, action, input) {
      if (!config.autoLogin || !expectedHost(request)) throw expiredLogin();
      const handle = incomingCookie(request);
      const key = handle && digest(handle);
      const entry = key && pending.get(key);
      const completing = action === 'complete-login';
      const cancel = action === 'cancel';
      if (!entry || entry.mode !== (completing ? 'complete' : 'association')
        || (!completing && (typeof input.associationId !== 'string' || entry.associationId !== input.associationId))) {
        throw expiredLogin();
      }
      const current = () => pending.get(key) === entry && entry.expiresAt > config.now();
      function dispose() {
        if (pending.get(key) !== entry) return;
        pending.delete(key);
        clearCookie(response);
      }
      if (cancel) { dispose(); return { ok: true }; }
      if (entry.claimed) throw expiredLogin();
      entry.claimed = true;
      try {
        if (!current()) throw expiredLogin();
        requireSignedOut(request);
        const confirmation = completing ? undefined : {
          accountId: entry.accountId, email: input.email, password: input.password, current,
        };
        const result = completing && entry.accountId
          ? { associationRequired: true, accountId: entry.accountId }
          : await auth.completeOidcLogin(request, response, entry.identity, confirmation);
        if (!result.associationRequired) return result;
        if (!completing || !current() || !result.accountId) throw expiredLogin();
        // A provider can report an address without vouching for it. In this case prove control
        // of the same provider account again before inviting the person to enter a local password.
        if (!entry.identity.emailVerified && !entry.accountId) {
          return await service.start(request, response, 'assure', undefined, { entry, current, accountId: result.accountId });
        }
        const associationId = random();
        pending.set(key, { mode: 'association', identity: entry.identity, expiresAt: entry.expiresAt,
          accountId: result.accountId, associationId, attempts: 0 });
        return { associationRequired: true, associationId, provider: config.issuer,
          displayName: entry.identity.name, address: entry.identity.email };
      } catch (error) {
        if (!completing && error instanceof RequestError && error.status === 401) {
          if (!current() || ++entry.attempts >= 3) throw expiredLogin();
          pending.set(key, { ...entry, claimed: false });
          throw new RequestError(401, 'invalid_credentials', 'Vérifiez votre adresse et votre mot de passe Canevif.');
        }
        throw error;
      } finally {
        dispose();
      }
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
          ...(entry.session || entry.mode === 'assure' ? { maxAge: 0 } : {}),
        });
        const { iss, sub, aud, azp, auth_time: authTime } = tokens.claims() ?? {};
        const verifiedAt = config.now();
        if (iss !== config.issuer || typeof sub !== 'string' || !/^[\x20-\x7e]{1,255}$/.test(sub)
          || (Array.isArray(aud) && aud.length > 1 && azp !== config.clientId)
          || (azp !== undefined && azp !== config.clientId)
          || pending.get(key) !== entry || entry.expiresAt <= verifiedAt) return fail();

        if (entry.mode === 'assure') {
          if (!Number.isSafeInteger(authTime) || authTime < Math.floor(entry.startedAt / 1000) - verificationClockToleranceSeconds
            || authTime > Math.floor(verifiedAt / 1000) + verificationClockToleranceSeconds || entry.identity.subject !== sub
            || auth.readSession(request)) return fail();
          pending.set(key, { mode: 'complete', identity: entry.identity, accountId: entry.accountId, expiresAt: entry.expiresAt });
          return { location: '/?oidc=complete' };
        }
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
        if (config.autoLogin) {
          let claims = tokens.claims();
          // Use UserInfo only from the registered origin, with the subject checked by openid-client.
          const endpoint = configured.serverMetadata().userinfo_endpoint;
          if (!claims.email && endpoint && tokens.access_token && !store.oidcUser(iss, sub)
            && new URL(endpoint).origin === config.issuerUrl.origin) {
            trustedEndpoint(endpoint);
            const info = await client.fetchUserInfo(configured, tokens.access_token, sub);
            claims = { name: claims.name ?? info.name, email: info.email, email_verified: info.email_verified };
          }
          if (pending.get(key) !== entry || entry.expiresAt <= config.now()) return fail();
          // Resolve the account on the same origin. The Strict session cookie may be absent on the callback.
          pending.set(key, { mode: 'complete', expiresAt: entry.expiresAt, identity: loginProfile(iss, sub, verifiedAt, claims) });
          return { location: '/?oidc=complete' };
        }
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
  return service;
}
