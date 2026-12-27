import { createHash, randomBytes, scrypt as derivePassword, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { asks } from './asker.mjs';
import { databaseLinkLost } from './database.mjs';
import { encryptedOf } from './public-ingress.mjs';
import { emailAddress, invalid, nameText, personName, RequestError } from './validation.mjs';

const scrypt = promisify(derivePassword);
const cookieName = 'canevif_session';
const sessionDuration = 7 * 24 * 60 * 60 * 1000;
const attemptWindow = 5 * 60 * 1000;
// A whole organization can share one address. A sign-in waits as long as this window, so two windows can overlap:
// twice this ceiling stays under the 4096 pending sign-ins of oidc.mjs, and one address cannot fill them.
const oidcStartsPerAddress = 510;
// Flows tied to a local password keep the former ceiling.
const localOidcStartsPerAddress = 60;
const tokenDigest = (token) => createHash('sha256').update(token).digest('hex');
const publicSessionPattern = /^[a-f0-9]{32}$/;

export async function passwordDigest(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}

/** Inscription par mot de passe : ouverte par défaut. La fermer laisse entrer les comptes qui existent. */
export function passwordRegistrationOpen(env) {
  const value = env.CANEVIF_PASSWORD_REGISTRATION;
  if (value !== undefined && value !== '0' && value !== '1') throw new Error('CANEVIF_PASSWORD_REGISTRATION requires 0 or 1');
  return value !== '0';
}

export function publicSessionId(value) {
  if (typeof value !== 'string' || !publicSessionPattern.test(value)) throw invalid('Identifiant de session invalide.');
  return value;
}

export function sessionQuery(params) {
  const limit = params.get('limit');
  const cursor = params.get('cursor');
  if (limit !== null && (!/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100)) {
    throw invalid('Pagination des sessions invalide.');
  }
  return { limit: limit === null ? 50 : Number(limit), cursor: cursor === null ? null : publicSessionId(cursor) };
}

function passwordInput(password, register) {
  if (typeof password !== 'string' || password.length > 256 || password.length < (register ? 8 : 1)) {
    throw invalid(register ? 'Le mot de passe doit contenir entre 8 et 256 caractères.' : 'Mot de passe invalide.');
  }
  return password;
}

function sessionHash(request) {
  const cookie = request.headers.cookie?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`));
  const token = cookie?.slice(cookieName.length + 1);
  return token && /^[a-z0-9_\-]{43}$/i.test(token) ? tokenDigest(token) : null;
}

/** `limits` : celles de tous les pods (shared-limits.mjs). */
export function createAuth(store, { secureCookies, authRateLimit, limits, clientAddress, passwordRegistration = true }) {

  const refuse = () => new RequestError(429, 'rate_limited', 'Trop de tentatives. Réessayez dans quelques minutes.');
  const attempts = !authRateLimit ? null : Object.fromEntries(Object.entries({
    ip: 500, email: 12, join: 60, 'join-ip': 1000, oidc: oidcStartsPerAddress, 'oidc-local': localOidcStartsPerAddress,
  }).map(([name, most]) => [name, limits.budget(`auth:${name}`, { most, window: attemptWindow, refuse })]));

  async function attempt(request, email) {
    if (!attempts) return;
    await attempts.ip.take(clientAddress(request));
    await attempts.email.take(email);
  }

  /** Entrées par l’adresse d’un tableau : bornées par compte et par adresse réseau, comme les connexions. */
  async function limitBoardJoin(request, userId) {
    if (!attempts) return false;
    // Le compte d’abord : ses essais déjà refusés n’entament pas la part de ses voisins de réseau.
    const waited = await attempts.join.take(userId);
    return await attempts['join-ip'].take(clientAddress(request)) || waited;
  }

  function cookie(request, token, maxAge) {
    const secure = secureCookies || encryptedOf(request);
    return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  }

  function readSession(request) {
    const hash = sessionHash(request);
    const found = store.sessionInfo(hash);
    const session = found ? { ...found, hash } : null;
    asks(session);
    return session;
  }

  function issueSession(request, response, persist) {
    const previous = sessionHash(request);
    const token = randomBytes(32).toString('base64url');
    const time = Date.now();
    const hash = tokenDigest(token);
    const user = persist(previous, hash, time, time + sessionDuration);
    if (!user || user.associationRequired) return user;
    asks({ user, hash });
    response.appendHeader('Set-Cookie', cookie(request, token, sessionDuration / 1000));
    return { user, previous };
  }

  function startSession(request, response, user, authMethod, oidcProof, passwordHash) {
    return issueSession(request, response, (previous, hash, createdAt, expiresAt) => {
      store.replaceSession(previous, hash, user.id, createdAt, expiresAt, authMethod, oidcProof, passwordHash);
      return user;
    });
  }

  async function verifyPassword(request, email, input) {
    const password = passwordInput(input, false);
    await attempt(request, email);
    const candidate = store.userByEmail(email);
    const row = candidate && !candidate.password_hash.startsWith('!')
      && !store.scimDirectory.managed(candidate.id) ? candidate : null;
    const [salt, hash] = row?.password_hash.split(':') ?? ['0'.repeat(32), '0'.repeat(128)];
    const derived = await scrypt(password, salt, 64);
    if (!timingSafeEqual(derived, Buffer.from(hash, 'hex')) || !row) {
      throw new RequestError(401, 'invalid_credentials', 'Adresse e-mail ou mot de passe incorrect.');
    }
    return { user: { id: row.id, name: row.name, email: row.email }, passwordHash: row.password_hash };
  }

  /** La personne connectée redonne son mot de passe pour changer son compte. */
  async function ownPassword(request, password) {
    const session = readSession(request);
    if (!session) throw new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');
    store.accountProfile.requirePassword(session.user.id);
    try { return { session, verified: (await verifyPassword(request, session.user.email, password)).passwordHash }; } catch (error) {
      if (error.code !== 'invalid_credentials') throw error;
      // 401 dirait à la page que la session est finie.
      throw new RequestError(403, 'wrong_password', 'Le mot de passe actuel est incorrect.');
    }
  }

  return {
    limitBoardJoin,
    readSession,
    sessionHash,
    startSession,
    async completeOidcLogin(request, response, identity, confirmation) {
      const unavailable = () => new RequestError(401, 'unauthorized', 'Connexion indisponible.');
      try {
        let local = null;
        if (confirmation !== undefined) {
          const email = emailAddress(confirmation.email);
          if (!identity.email || email !== identity.email) throw unavailable();
          const { user, passwordHash } = await verifyPassword(request, email, confirmation.password);
          if (user.id !== confirmation.accountId || !await confirmation.current()) throw unavailable();
          local = { accountId: user.id, passwordHash };
        }
        const result = issueSession(request, response, (previous, hash, createdAt, expiresAt) =>
          store.completeOidcLogin(previous, hash, createdAt, expiresAt, identity, local));
        if (!result) throw unavailable();
        return result;
      } catch (error) {
        // Une base coupée n’est pas un mauvais mot de passe : l’essai n’est pas perdu.
        if (error.code === databaseLinkLost || error instanceof RequestError && error.status === 429) throw error;
        throw unavailable();
      }
    },
    completeOidcVerification(request, response, session, proof) {
      return issueSession(request, response, (previous, hash, createdAt, expiresAt) => previous === session.hash
        ? store.replaceVerifiedOidcSession(previous, hash, session.user.id, createdAt, expiresAt, proof) : null);
    },
    async throttleOidc(request, { local = false } = {}) {
      await attempts?.[local ? 'oidc-local' : 'oidc'].take(clientAddress(request));
    },
    requireSession(request) {
      const session = readSession(request);
      if (!session) throw new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');
      return session;
    },
    async register(request, response, input) {
      // Avant toute lecture : la réponse ne dit rien de l’adresse envoyée.
      if (!passwordRegistration) {
        throw new RequestError(403, 'registration_closed', 'Les comptes se créent par la connexion de votre organisation.');
      }
      const name = personName(input.name);
      const email = nameText(emailAddress(input.email), 'L’adresse e-mail', 254);
      const password = passwordInput(input.password, true);
      await attempt(request, email);
      return startSession(request, response, store.createUser(name, email, await passwordDigest(password)), 'password');
    },
    async login(request, response, input) {
      const email = emailAddress(input.email);
      const { user, passwordHash } = await verifyPassword(request, email, input.password);
      return startSession(request, response, user, 'password', undefined, passwordHash);
    },
    /** Exige l’ancien mot de passe ; ferme toutes les autres sessions et rend leurs empreintes. `fresh` : account-profile.mjs. */
    async changePassword(request, { currentPassword, newPassword, removeIdentity = false, ...rest }, fresh) {
      if (Object.keys(rest).length || typeof removeIdentity !== 'boolean') throw invalid('Changement de mot de passe invalide.');
      const next = passwordInput(newPassword, true);
      const { session, verified } = await ownPassword(request, currentPassword);
      if (next === currentPassword) throw invalid('Choisissez un mot de passe différent de l’actuel.');
      return store.accountProfile.changePassword(session.user.id, session.hash, verified, await passwordDigest(next), { removeIdentity, fresh });
    },
    /** Exige le mot de passe ; retire l’identité d’organisation associée et ferme les autres sessions. */
    async removeIdentity(request, { password, ...rest }, fresh) {
      if (Object.keys(rest).length) throw invalid('Retrait invalide.');
      const { session, verified } = await ownPassword(request, password);
      return store.accountProfile.removeIdentity(session.user.id, session.hash, verified, fresh);
    },
    async confirmPassword(request, password) {
      const session = readSession(request);
      if (!session) throw new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');
      await verifyPassword(request, session.user.email, password);
      if (!store.sessionInfo(session.hash)) throw new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');
      return session;
    },
    logout(request, response) {
      const hash = sessionHash(request);
      asks(null);
      if (hash) store.deleteSession(hash);
      response.appendHeader('Set-Cookie', cookie(request, '', 0));
      return hash;
    },
    /** Efface, dans la base, les sessions échues ; un seul pod le fait. */
    cleanup() { store.deleteExpiredSessions(); },
  };
}
