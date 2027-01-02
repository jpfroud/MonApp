import { sharedLimit } from './adjustable-share.mjs';
import { createHash, createHmac, randomBytes, scrypt as derivePassword, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { asks } from './asker.mjs';
import { databaseLinkLost } from './database.mjs';
import { isEasyPassword } from './easy-passwords.mjs';
import { networkBudget } from './networks.mjs';
import { passwordWork, placesPerNetwork } from './password-work.mjs';
import { createProcessKeys, signedBy } from './process-keys.mjs';
import { expiredSessionBatch } from './paced-cleanup.mjs';
import { encryptedOf, relayedFrom } from './public-ingress.mjs';
import { emailAddress, invalid, nameText, personName, RequestError } from './validation.mjs';

const scrypt = promisify(derivePassword);
const formerName = 'canevif_session';
/** Sous `__Host-`, le navigateur ne garde que ce que cette adresse a posé elle-même, en HTTPS. L’ancien nom n’est jamais relu en HTTPS. */
export const sessionCookieName = secure => secure ? '__Host-canevif_session' : formerName;
const deviceCookieName = secure => secure ? '__Host-canevif_device' : 'canevif_device';
const deviceDuration = 180 * 24 * 60 * 60 * 1000;
const sessionDuration = 7 * 24 * 60 * 60 * 1000;
const attemptWindow = 5 * 60 * 1000;
// A whole organization can share one address. A sign-in in progress stays in the browser: no address can fill a common store (oidc.mjs).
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
  if (value !== undefined && value !== '0' && value !== '1') throw new Error('CANEVIF_PASSWORD_REGISTRATION must be 0 or 1.');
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

/** Le mot de passe que quelqu’un se choisit. `own` : son adresse et son nom. */
function chosenPassword(value, own) {
  const password = passwordInput(value, true);
  if (isEasyPassword(password, own)) {
    throw new RequestError(400, 'password_too_easy', 'Ce mot de passe est trop facile à deviner. Choisissez-en un autre, par exemple quelques mots sans lien entre eux.');
  }
  return password;
}

const cookieValue = (request, name) => request.headers?.cookie?.split(';').map(part => part.trim())
  .find(part => part.startsWith(`${name}=`))?.slice(name.length + 1);

/**
 * `limits` : celles de tous les pods (shared-limits.mjs). `deviceKey` signe le témoin d’un appareil connu. `formerCookie` : pendant une mise à jour
 * à plusieurs pods, poser aussi l’ancien témoin, que seuls les pods d’avant relisent ; à retirer avec la version qui suivra la 1.0.4.
 */
export function createAuth(store, { secureCookies, authRateLimit, limits, clientAddress, passwordRegistration = true,
  deviceKey = createProcessKeys()('known-device'), formerCookie = false }) {
  const secured = request => secureCookies || encryptedOf(request);

  function sessionHash(request) {
    const named = name => {
      const token = cookieValue(request, name);
      return token && /^[a-z0-9_\-]{43}$/i.test(token) ? tokenDigest(token) : null;
    };
    const hash = named(sessionCookieName(secured(request)));
    // Portée par un autre pod, qui a déjà reconnu cette personne : pendant la mise à jour, il est peut-être d’avant et ne connaît que l’ancien
    // témoin. Une page qui arrive ici directement n’est jamais reconnue par lui.
    if (!formerCookie || !request[relayedFrom] || !secured(request) || hash && store.sessionInfo(hash)) return hash;
    return named(formerName) ?? hash;
  }

  const refuse = () => new RequestError(429, 'rate_limited', 'Trop de tentatives. Réessayez dans quelques minutes.');
  // Une ou deux salles de 120 personnes s’inscrivent ensemble derrière une même adresse.
  const registrations = sharedLimit('CANEVIF_REGISTRATIONS_PER_NETWORK', 300, 10_000);
  const refuseRegistration = () => new RequestError(429, 'registration_rate_limited',
    'Trop d’inscriptions depuis votre réseau. Si vous avez déjà un compte, connectez-vous ; sinon, réessayez dans quelques minutes.');
  const attempts = !authRateLimit ? null : Object.fromEntries(Object.entries({
    email: 12, known: 12, registration: 12, join: 60,
  }).map(([name, most]) => [name, limits.budget(`auth:${name}`, { most, window: attemptWindow, refuse })]).concat(Object.entries({
    ip: [500, 2000], 'registration-ip': [registrations, 4 * registrations], taken: [20, 80], 'join-ip': [1000, 4000], oidc: [oidcStartsPerAddress, 4080], 'oidc-local': [localOidcStartsPerAddress, 480],
  }).map(([name, [most, wide]]) => [name, networkBudget(limits, `auth:${name}`, { most, wide, window: attemptWindow,
    refuse: ['registration-ip', 'taken'].includes(name) ? refuseRegistration : refuse })])));

  const deviceSeal = (key, row, nonce, expires) => createHmac('sha256', key)
    .update(JSON.stringify(['device', row.id, row.password_hash, nonce, expires])).digest('base64url');

  /**
   * Un essai de connexion puise dans la part de l’adresse e-mail, que n’importe qui peut épuiser. L’appareil où cette personne est déjà entrée, ou sa
   * session ouverte, a la sienne : personne d’autre ne lui ferme son compte. L’appareil ne donne aucun accès, et un autre mot de passe l’oublie.
   */
  function knownKey(request, email) {
    const hash = sessionHash(request);
    if (hash && store.sessionInfo(hash)?.user.email === email) return `session\0${hash}`;
    const [nonce, expires, seal, ...rest] = cookieValue(request, deviceCookieName(secured(request)))?.split('.') ?? [];
    if (!seal || rest.length || !/^[\w-]{22}$/u.test(nonce) || !/^\d{13}$/u.test(expires) || !/^[\w-]{43}$/u.test(seal) || Number(expires) <= Date.now()) return null;
    const row = store.userByEmail(email);
    return row && signedBy(deviceKey, key => timingSafeEqual(Buffer.from(deviceSeal(key, row, nonce, expires)), Buffer.from(seal)))
      ? `device\0${row.id}\0${nonce}` : null;
  }

  function rememberDevice(request, response, email) {
    if (!attempts) return;
    const nonce = randomBytes(16).toString('base64url');
    const expires = String(Date.now() + deviceDuration);
    response.appendHeader('Set-Cookie', cookie(request, `${nonce}.${expires}.${deviceSeal(deviceKey, store.userByEmail(email), nonce, expires)}`,
      deviceDuration / 1000, deviceCookieName(secured(request))));
  }

  /** Un calcul de mot de passe, à son tour (password-work.mjs) ; l’essai se compte une fois la place prise. */
  function inTurn(request, email, action, { registering = false } = {}) {
    const address = clientAddress(request);
    return passwordWork.run({ address, kind: 'account', most: attempts ? placesPerNetwork : Infinity,
      refuse: () => Object.assign(new RequestError(429, 'rate_limited', 'Trop de connexions au même moment depuis votre réseau. Réessayez dans un instant.'), { retryAfter: 5 }),
      gone: () => request.socket?.destroyed === true,
      async before() {
        if (!attempts) return;
        if (registering) {
          // Bien moins que des connexions : une inscription dit si une adresse est connue.
          await attempts['registration-ip'].take(address);
          await attempts.registration.take(email);
          return;
        }
        await attempts.ip.take(address);
        const known = knownKey(request, email);
        await (known ? attempts.known.take(known) : attempts.email.take(email));
      } }, action);
  }

  /** Entrées par l’adresse d’un tableau : bornées par compte et par adresse réseau, comme les connexions. */
  async function limitBoardJoin(request, userId) {
    if (!attempts) return false;
    // Le compte d’abord : ses essais déjà refusés n’entament pas la part de ses voisins de réseau.
    const waited = await attempts.join.take(userId);
    return await attempts['join-ip'].take(clientAddress(request)) || waited;
  }

  function cookie(request, token, maxAge, name = sessionCookieName(secured(request))) {
    const secure = secured(request);
    return `${name}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  }

  function setSession(request, response, token, maxAge) {
    response.appendHeader('Set-Cookie', cookie(request, token, maxAge));
    if (!secured(request)) return;
    if (formerCookie) response.appendHeader('Set-Cookie', cookie(request, token, maxAge, formerName));
    else if (cookieValue(request, formerName) !== undefined) response.appendHeader('Set-Cookie', cookie(request, '', 0, formerName));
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
    if (!user || user.associationRequired || user.associationReserved) return user;
    asks({ user, hash });
    setSession(request, response, token, sessionDuration / 1000);
    return { user, previous };
  }

  function startSession(request, response, user, authMethod, oidcProof, passwordHash) {
    return issueSession(request, response, (previous, hash, createdAt, expiresAt) => {
      store.replaceSession(previous, hash, user.id, createdAt, expiresAt, authMethod, oidcProof, passwordHash);
      return user;
    });
  }

  /** `next` : le nouveau mot de passe d’un changement, calculé dans la même place, une fois l’ancien reconnu. */
  async function verifyPassword(request, email, input, next) {
    const password = passwordInput(input, false);
    const { row, nextHash } = await inTurn(request, email, async () => {
      const candidate = store.userByEmail(email);
      const row = candidate && !candidate.password_hash.startsWith('!')
        && !store.scimDirectory.managed(candidate.id) ? candidate : null;
      const [salt, hash] = row?.password_hash.split(':') ?? ['0'.repeat(32), '0'.repeat(128)];
      const matched = timingSafeEqual(await scrypt(password, salt, 64), Buffer.from(hash, 'hex')) && row;
      return { row: matched, nextHash: matched && next !== undefined ? await passwordDigest(next) : undefined };
    });
    if (!row) {
      throw new RequestError(401, 'invalid_credentials', 'Adresse e-mail ou mot de passe incorrect.');
    }
    return { user: { id: row.id, name: row.name, email: row.email }, passwordHash: row.password_hash, nextHash };
  }

  /** La personne connectée redonne son mot de passe pour changer son compte. */
  async function ownPassword(request, password, next) {
    const session = readSession(request);
    if (!session) throw new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');
    store.accountProfile.requirePassword(session.user.id);
    try {
      const { passwordHash, nextHash } = await verifyPassword(request, session.user.email, password, next);
      return { session, verified: passwordHash, nextHash };
    } catch (error) {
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
          local = { accountId: user.id, passwordHash, cleared: confirmation.cleared };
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
      const password = chosenPassword(input.password, [email, name]);
      const digest = await inTurn(request, email, () => passwordDigest(password), { registering: true });
      let user;
      try { user = store.createUser(name, email, digest); } catch (error) {
        // Au-delà, la même réponse qu’un réseau qui s’inscrit trop : elle ne nomme pas l’adresse. Une adresse neuve passe encore et crée un compte : `registration-ip` borne donc seul qui sonde.
        if (error.code === 'email_taken') await attempts?.taken.take(clientAddress(request));
        throw error;
      }
      const started = startSession(request, response, user, 'password');
      rememberDevice(request, response, email);
      return started;
    },
    async login(request, response, input) {
      const email = emailAddress(input.email);
      const { user, passwordHash } = await verifyPassword(request, email, input.password);
      const started = startSession(request, response, user, 'password', undefined, passwordHash);
      rememberDevice(request, response, email);
      return started;
    },
    /** Exige l’ancien mot de passe ; ferme toutes les autres sessions et rend leurs empreintes. `fresh` : account-profile.mjs. */
    async changePassword(request, { currentPassword, newPassword, removeIdentity = false, ...rest }, fresh) {
      if (Object.keys(rest).length || typeof removeIdentity !== 'boolean') throw invalid('Changement de mot de passe invalide.');
      const own = readSession(request)?.user;
      const next = chosenPassword(newPassword, own && [own.email, own.name]);
      const { session, verified, nextHash } = await ownPassword(request, currentPassword, next);
      if (next === currentPassword) throw invalid('Choisissez un mot de passe différent de l’actuel.');
      return store.accountProfile.changePassword(session.user.id, session.hash, verified, nextHash, { removeIdentity, fresh });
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
      setSession(request, response, '', 0);
      return hash;
    },
    /** Efface, dans la base, un lot de sessions échues ; un seul pod le fait. Vrai s’il en reste sans doute. */
    cleanup: () => store.deleteExpiredSessions()?.changes >= expiredSessionBatch,
  };
}
