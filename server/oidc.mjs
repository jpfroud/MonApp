import { randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import * as client from 'openid-client';
import { createIdentityLinkGrants, identityLinkReserved, identityLinkSuspended } from './identity-links-guard.mjs';
import { createOidcFlows } from './oidc-flows.mjs';
import { emailAddress, RequestError } from './validation.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from './organization-sso-proof.mjs';

export const oidcCallbackPath = '/api/auth/oidc/callback';
const flowCookieName = '__Host-canevif-oidc';
const flowLifetime = 5 * 60 * 1000;
/** Pour toute l’installation, tous pods confondus : le matin, des milliers de personnes passent en même temps chez leur fournisseur. */
const maxPending = 4096; // Associations et vérifications en cours ; une simple connexion n’y entre pas (oidc-flows.mjs).
const verificationClockToleranceSeconds = 30;
const opaquePattern = /^[A-Za-z0-9_-]{43}$/;
const startPattern = /^s1\.[A-Za-z0-9_-]{100,2000}$/;
const random = () => randomBytes(32).toString('base64url');
const unavailable = () => new RequestError(503, 'oidc_unavailable', 'La connexion au fournisseur est indisponible.');
const verificationUnavailable = () => new RequestError(403, 'oidc_verification_unavailable', 'La vérification de votre identité d’organisation n’a pas pu être confirmée.');
const failureLocation = '/?oidc=error';
/** Nos codes et ceux des bibliothèques. Les mots du fournisseur, qu’il choisit, ne passent que par la liste `answers`. */
const reasonPattern = /^[A-Za-z][A-Za-z0-9_-]{0,59}$/u;
const reasonOf = error => {
  const answered = [error?.error, error?.cause?.error].find(value => value !== undefined);
  if (answered !== undefined) return answers.has(answered) ? answered : 'provider_error';
  return [error?.cause?.cause?.code, error?.cause?.code, error?.code, error?.name].find(value => typeof value === 'string' && reasonPattern.test(value)) ?? 'unknown';
};
/** Pour la personne qui branche le fournisseur : l’écran, lui, ne dit rien de la cause. */
const answers = new Set(['access_denied', 'account_selection_required', 'consent_required', 'interaction_required', 'invalid_client', 'invalid_grant', 'invalid_request',
  'invalid_scope', 'login_required', 'server_error', 'temporarily_unavailable', 'unauthorized_client', 'unsupported_grant_type', 'unsupported_response_type']);
const report = (step, reason, reference) => console.error(`Canevif sign-in, ${step}:`, reason, ...(reference ? [`(${reference})`] : []));
/** Lu par la page une seule fois : la personne le donne à qui tient le journal. Il ne dit rien de la cause. */
const referenceCookie = reference => `canevif-oidc-ref=${reference}; Path=/; Max-Age=60; Secure; SameSite=Lax`;
const coded = (message, code) => Object.assign(new Error(message), { code });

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
  try { url = new URL(value); } catch { throw new Error('CANEVIF_OIDC_ISSUER et CANEVIF_PUBLIC_ORIGIN doivent être des adresses https:// complètes, sans compte ni paramètre.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('CANEVIF_OIDC_ISSUER et CANEVIF_PUBLIC_ORIGIN doivent être des adresses https:// complètes, sans compte ni paramètre.');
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
    throw new Error('CANEVIF_OIDC_CLIENT_SECRET_FILE : ce fichier est absent, illisible ou mal formé. Il doit être lisible par le compte 1000 ou le groupe 0, et tenir le secret seul, sur une ligne, sans espace. Avec Compose, son chemin sur l’hôte est CANEVIF_OIDC_SECRET_PATH.');
  }
}

export function oidcOptions(env, secureCookies, test) {
  const { CANEVIF_OIDC_ISSUER: issuer, CANEVIF_OIDC_CLIENT_ID: clientId, CANEVIF_PUBLIC_ORIGIN: origin,
    CANEVIF_OIDC_CLIENT_SECRET: directSecret, CANEVIF_OIDC_CLIENT_SECRET_FILE: secretFile } = env;
  const automatic = env.CANEVIF_OIDC_AUTO_LOGIN;
  if (automatic !== undefined && automatic !== '0' && automatic !== '1') throw new Error('CANEVIF_OIDC_AUTO_LOGIN doit être 0 ou 1.');
  const autoLogin = automatic === '1';
  if (!autoLogin && issuer === undefined && clientId === undefined && directSecret === undefined && secretFile === undefined && !test) return null;
  if (directSecret !== undefined && secretFile !== undefined) throw new Error('Connexion d’entreprise : donner CANEVIF_OIDC_CLIENT_SECRET ou CANEVIF_OIDC_CLIENT_SECRET_FILE, pas les deux.');
  if (!issuer || !clientId || (!directSecret && secretFile === undefined) || !origin || !secureCookies) {
    throw new Error('Connexion d’entreprise : il faut ensemble CANEVIF_OIDC_ISSUER, CANEVIF_OIDC_CLIENT_ID, un secret (CANEVIF_OIDC_CLIENT_SECRET_FILE), CANEVIF_PUBLIC_ORIGIN en https:// et CANEVIF_SECURE_COOKIES=1.');
  }
  const issuerUrl = secureUrl(issuer);
  const publicOrigin = secureUrl(origin);
  if (issuerUrl.pathname.includes('/.well-known/') || publicOrigin.pathname !== '/') {
    throw new Error('CANEVIF_OIDC_ISSUER est l’identifiant du fournisseur, sans « /.well-known/… » ; CANEVIF_PUBLIC_ORIGIN n’a pas de chemin.');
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
  return opaquePattern.test(token) || startPattern.test(token) ? token : null;
}

function flowCookie(token, age) {
  return `${flowCookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
}

/** `state` : ce que tous les pods gardent ensemble (postgres/shared.mjs). */
export function createOidc(config, auth, store, state, startKey) {
  if (!config) return { enabled: false, async cleanup() {}, async cancel() {}, async endSessions() {} };
  if (!startKey) throw new TypeError('OIDC requires the installation key');
  const flows = createOidcFlows(state, { now: config.now, most: maxPending, startKey });
  const grants = createIdentityLinkGrants(state, { now: config.now });
  /** Le fournisseur certifie l’adresse même du compte : `true`. Sinon, les espaces dont l’administration a autorisé l’association. */
  const clearance = async (userId, identity) => identity.emailVerified && identity.email === store.accountEmail(userId) ? true
    : grants.standing(store.identityLinks.reservedBy(userId), userId);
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
      throw coded('Untrusted OIDC endpoint', 'oidc_endpoint_elsewhere');
    }
  }

  /** Les réclamations du jeton, complétées par UserInfo quand l’adresse y manque. */
  async function addressed(configured, tokens, sub) {
    const claims = tokens.claims();
    // Use UserInfo only from the registered origin, with the subject checked by openid-client.
    const endpoint = configured.serverMetadata().userinfo_endpoint;
    if (claims.email || !endpoint || !tokens.access_token || new URL(endpoint).origin !== config.issuerUrl.origin) return claims;
    trustedEndpoint(endpoint);
    const info = await client.fetchUserInfo(configured, tokens.access_token, sub);
    return { name: claims.name ?? info.name, email: info.email, email_verified: info.email_verified };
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
        if (metadata.issuer !== config.issuer || !metadata.supportsPKCE('S256')) throw coded('OIDC issuer or PKCE mismatch', 'oidc_issuer_or_pkce');
        for (const endpoint of [metadata.authorization_endpoint, metadata.token_endpoint, metadata.jwks_uri]) trustedEndpoint(endpoint);
        return resolved;
      })().catch(error => {
        provider = undefined;
        report('provider discovery', reasonOf(error));
        throw unavailable();
      });
    }
    return provider;
  }

  async function forget(request) {
    const handle = incomingCookie(request);
    if (handle) await flows.forget(handle);
    return Boolean(handle);
  }

  function clearCookie(response) { response.appendHeader('Set-Cookie', flowCookie('', 0)); }

  function activeSession(session) {
    return store.sessionInfo(session.hash)?.user.id === session.user.id;
  }

  function linkSessionRequired() {
    return new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');
  }

  function verificationSession(request) {
    const session = auth.requireSession(request);
    const pins = request.headersDistinct['x-canevif-account'];
    if (pins?.length !== 1 || pins[0] !== session.user.id) throw verificationUnavailable();
    return session;
  }

  function requireSignedOut(request) {
    if (auth.readSession(request)) throw new RequestError(409, 'oidc_already_signed_in', 'Déconnectez-vous avant de changer de mode de connexion.');
  }

  const service = {
    enabled: true,
    cleanup: flows.sweep,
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
    async cancel(request, response) {
      if (!incomingCookie(request)) return;
      clearCookie(response);
      // Ce qui précède a réussi. Sans son témoin, une connexion commencée ne sert plus à personne et s’efface d’elle-même.
      await forget(request).catch(error => console.error('Canevif oidc cleanup:', error.code ?? error.name));
    },
    /** Fait le ménage aussitôt. La sûreté n’en dépend pas : lier ou vérifier une identité relit la session dans la base. */
    async endSessions(hashes) {
      if (hashes.length) await flows.endSessions(hashes);
    },
    async start(request, response, mode, password, challenge) {
      if (!ownOrigin(request)) throw new RequestError(403, 'invalid_origin', 'Origine de requête refusée.');
      await auth.throttleOidc(request, { local: mode === 'link' || mode === 'assure' });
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
      if (challenge && !await challenge.current()) throw expiredLogin();
      await forget(request);
      if (session && !activeSession(session)) throw linkSessionRequired();
      if (mode === 'verify' && store.oidcSubject(config.issuer, session.user.id) !== subject) throw verificationUnavailable();
      if (!session) requireSignedOut(request);

      const time = config.now();
      const state = random();
      const nonce = random();
      const authorization = client.buildAuthorizationUrl(configured, {
        redirect_uri: redirectUri.href, response_type: 'code', response_mode: 'query', scope: config.autoLogin && mode === 'login' ? 'openid email profile'
          // L’adresse ne sert qu’à qui un espace demande plus que son mot de passe : les autres associations ne changent pas.
          : mode === 'link' && store.identityLinks.reservedBy(session.user.id).length ? 'openid email' : 'openid',
        code_challenge: pkceChallenge, code_challenge_method: 'S256', state, nonce,
        ...(session || challenge ? { prompt: 'login', max_age: '0' } : {}),
      });
      const expiresAt = challenge?.expiresAt ?? time + flowLifetime;
      const handle = await flows.begin({ mode, state, nonce, verifier, subject, startedAt: time,
        ...(session && { session: { hash: session.hash, user: { id: session.user.id } } }),
        ...(challenge && { identity: challenge.identity, accountId: challenge.accountId }) }, expiresAt);
      if (!handle) throw new RequestError(429, 'rate_limited', 'Trop de connexions sont en cours. Réessayez plus tard.');
      response.appendHeader('Set-Cookie', flowCookie(handle, Math.ceil((expiresAt - time) / 1000)));
      return { authorizationUrl: authorization.href };
    },
    allowLink: (organizationId, userId) => grants.allow(organizationId, userId),
    linkAllowedUntil: (organizationId, userId) => grants.until(organizationId, userId),
    /** Au départ et à la désactivation. Si la base se tait à cet instant, l’autorisation court encore jusqu’à son échéance, un jour au plus. */
    forgetLink: (organizationId, userId) => grants.spend([organizationId], userId),
    async finishLogin(request, response, action, input) {
      if (!config.autoLogin || !expectedHost(request)) throw expiredLogin();
      const handle = incomingCookie(request);
      const flow = handle ? await flows.read(handle) : undefined;
      const entry = flow?.entry;
      const completing = action === 'complete-login';
      const cancel = action === 'cancel';
      if (!entry || entry.mode !== (completing ? 'complete' : 'association')
        || (!completing && (typeof input.associationId !== 'string' || entry.associationId !== input.associationId))) {
        throw expiredLogin();
      }
      const current = () => flows.current(handle, flow);
      async function dispose() { if (await flows.finish(handle, flow)) clearCookie(response); }
      if (cancel) { await dispose(); return { ok: true }; }
      if (flow.claimed || !await flows.claim(handle, flow)) throw expiredLogin();
      try {
        requireSignedOut(request);
        const reserving = completing ? [] : store.identityLinks.reservedBy(entry.accountId);
        const confirmation = completing ? undefined : {
          accountId: entry.accountId, email: input.email, password: input.password, current,
          cleared: await clearance(entry.accountId, entry.identity),
        };
        const result = completing && entry.accountId
          ? { associationRequired: true, accountId: entry.accountId }
          : await auth.completeOidcLogin(request, response, entry.identity, confirmation);
        if (result.associationReserved) {
          await dispose();
          throw store.identityLinks.suspended(entry.accountId) ? identityLinkSuspended() : identityLinkReserved();
        }
        if (!result.associationRequired) {
          await grants.spend(reserving, entry.accountId);
          return result;
        }
        if (!completing || !await current() || !result.accountId) throw expiredLogin();
        // A provider can report an address without vouching for it. In this case prove control
        // of the same provider account again before inviting the person to enter a local password.
        if (!entry.identity.emailVerified && !entry.accountId) {
          return await service.start(request, response, 'assure', undefined, { identity: entry.identity, expiresAt: flow.expiresAt, current, accountId: result.accountId });
        }
        const associationId = random();
        if (!await flows.advance(handle, flow, { mode: 'association', identity: entry.identity, accountId: result.accountId, associationId })) throw expiredLogin();
        return { associationRequired: true, associationId, provider: config.issuer,
          displayName: entry.identity.name, address: entry.identity.email };
      } catch (error) {
        if (!completing && error instanceof RequestError && error.status === 401) {
          const attempts = flow.attempts + 1;
          if (attempts >= 3 || !await flows.advance(handle, flow, entry, attempts)) throw expiredLogin();
          throw new RequestError(401, 'invalid_credentials', 'Vérifiez votre adresse et votre mot de passe Canevif.');
        }
        throw error;
      } finally {
        // Prise par cette demande, elle ne resservira pas, même si la base ne répond plus.
        await dispose().catch(() => {});
      }
    },
    async completeVerification(request, response) {
      const session = verificationSession(request);
      const handle = incomingCookie(request);
      const flow = handle ? await flows.read(handle) : undefined;
      const entry = flow?.entry;
      if (entry?.mode !== 'verify' || !entry.proof
        || entry.session.hash !== session.hash || entry.session.user.id !== session.user.id) throw verificationUnavailable();
      // Retirée avant de servir : deux demandes, même sur deux pods, ne renouvellent pas deux fois.
      if (!await flows.finish(handle, flow)) throw verificationUnavailable();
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
      const flow = await flows.read(handle).catch(() => undefined);
      const entry = flow?.entry;
      if (!entry || flow.claimed || entry.state !== states[0] || !await flows.claim(handle, flow).catch(() => false)) return fail();
      // Notre propre demande revient : son refus s’explique dans le journal. Une adresse forgée, elle, n’y écrit rien.
      const refused = reason => {
        const reference = randomBytes(3).toString('hex').toUpperCase();
        report(entry.mode, reason, reference);
        response.appendHeader('Set-Cookie', referenceCookie(reference));
        return fail();
      };
      /** Dernière étape : retirée avant de servir, donc jamais deux fois. */
      let settled = false; // Terminée ou passée à la suite : plus rien à retirer.
      const finish = async () => {
        const mine = await flows.finish(handle, flow);
        settled = true;
        if (mine) clearCookie(response);
        return mine;
      };
      const advance = async next => {
        const mine = await flows.advance(handle, flow, next);
        settled = true;
        return mine;
      };
      try {
        const codes = url.searchParams.getAll('code');
        const answered = url.searchParams.get('error');
        if (answered !== null) return refused(answers.has(answered) ? answered : 'provider_error');
        if (codes.length !== 1 || !codes[0] || url.searchParams.getAll('iss').length > 1) return refused('oidc_answer_invalid');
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
          || (azp !== undefined && azp !== config.clientId)) return refused('oidc_token_invalid');
        // Annulée ou expirée pendant l’échange, `advance` et `finish` la refusent : rien ne se fait avant leur réponse.

        if (entry.mode === 'assure') {
          if (!Number.isSafeInteger(authTime) || authTime < Math.floor(entry.startedAt / 1000) - verificationClockToleranceSeconds
            || authTime > Math.floor(verifiedAt / 1000) + verificationClockToleranceSeconds || entry.identity.subject !== sub
            || auth.readSession(request)) return refused('oidc_identity_or_time');
          return await advance({ mode: 'complete', identity: entry.identity, accountId: entry.accountId })
            ? { location: '/?oidc=complete' } : fail();
        }
        if (entry.mode === 'verify') {
          const { session, subject, startedAt } = entry;
          const earliest = Math.floor(startedAt / 1000) - verificationClockToleranceSeconds;
          const latest = Math.floor(verifiedAt / 1000) + verificationClockToleranceSeconds;
          if (!Number.isSafeInteger(authTime) || authTime < earliest || authTime > latest
            || sub !== subject || !activeSession(session) || store.oidcSubject(iss, session.user.id) !== subject) return refused('oidc_identity_or_time');
          const subjectFingerprint = organizationSsoSubjectFingerprint(iss, sub);
          if (!profileFingerprint || !subjectFingerprint) return fail();
          const cookieSession = auth.readSession(request);
          if (cookieSession && cookieSession.hash !== session.hash) return fail();
          // The Lax flow cookie survives this redirect. The Strict session is rotated by the same-origin POST.
          return await advance({ mode: 'verify', session, proof: {
            issuer: iss, verifiedAt, authTime, profileFingerprint, subjectFingerprint,
          } }) ? { location: '/?oidc=verify' } : fail();
        }
        if (entry.mode === 'link') {
          const { hash, user } = entry.session;
          if (!await finish()) return fail();
          const reserving = store.identityLinks.reservedBy(user.id);
          const cleared = reserving.length
            ? await clearance(user.id, loginProfile(iss, sub, verifiedAt, await addressed(configured, tokens, sub))) : new Set();
          if (!store.identityLinks.allows(user.id, cleared)) {
            const suspended = store.identityLinks.suspended(user.id);
            refused(suspended ? 'oidc_link_suspended' : 'oidc_link_reserved');
            return { location: suspended ? '/?oidc=suspended' : '/?oidc=reserved' };
          }
          if (!store.linkOidcIdentity(iss, sub, hash, user.id, cleared)) return refused('oidc_link_refused');
          await grants.spend(reserving, user.id);
          return { location: '/?oidc=linked' };
        }
        if (auth.readSession(request)) return fail();
        if (config.autoLogin) {
          const claims = store.oidcUser(iss, sub) ? tokens.claims() : await addressed(configured, tokens, sub);
          // Resolve the account on the same origin. The Strict session cookie may be absent on the callback.
          return await advance({ mode: 'complete', identity: loginProfile(iss, sub, verifiedAt, claims) })
            ? { location: '/?oidc=complete' } : fail();
        }
        const user = store.oidcUser(iss, sub);
        if (!user) return refused('oidc_account_not_linked');
        if (!await finish()) return fail();
        const { previous } = auth.startSession(request, response, user, 'oidc', { issuer: iss, subject: sub, verifiedAt });
        // La marque distingue ce retour d’une arrivée ordinaire : lui seul reprend une invitation gardée dans l’onglet.
        return { location: '/?oidc=signed', previous };
      } catch (error) {
        return refused(reasonOf(error));
      } finally {
        // Encore à cette étape : la connexion n’a pas abouti, et ne se rejoue pas. Base injoignable : elle reste prise jusqu’à son expiration.
        if (!settled) await finish().catch(() => {});
      }
    },
  };
  return service;
}
