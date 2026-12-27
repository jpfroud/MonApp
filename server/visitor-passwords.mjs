import { randomBytes, scrypt as nativeScrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { passwordWork } from './password-work.mjs';
import { invalid, RequestError } from './validation.mjs';

const scrypt = promisify(nativeScrypt);
const parameters = { N: 32_768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const saltBytes = 16;
const digestBytes = 32;
const passwordBytes = 256;
const visibleMinimum = 12;
const controls = /[\p{Cc}\p{Bidi_Control}]/u;
const visible = /[\p{L}\p{N}\p{P}\p{S}]/u;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const hexSalt = /^[0-9a-f]{32}$/u;
const hexDigest = /^[0-9a-f]{64}$/u;
/** Toute une salle derrière la même adresse entre ensemble : autant de places que d’essais permis par minute. */
const placesPerNetwork = 20;

function hasVisibleMinimum(password) {
  let count = 0;
  for (const { segment } of graphemes.segment(password)) {
    if (visible.test(segment) && ++count >= visibleMinimum) return true;
  }
  return false;
}

export function visitorPassword(value, { creating = false } = {}) {
  if (typeof value !== 'string' || value.length === 0 || value.length > passwordBytes
    || !value.isWellFormed() || Buffer.byteLength(value, 'utf8') > passwordBytes || controls.test(value)
    || (creating && !hasVisibleMinimum(value))) {
    throw invalid(creating
      ? 'Le mot de passe du lien doit contenir au moins 12 caractères visibles, sans caractères de contrôle, et tenir dans 256 octets.'
      : 'Mot de passe du lien invalide.');
  }
  return value;
}

const busy = () => Object.assign(new RequestError(429, 'visitor_password_busy', 'La vérification des mots de passe est occupée. Réessayez dans un instant.'), { retryAfter: 2 });
const inTurn = ({ address, before } = {}, action) => passwordWork.run({ address, kind: 'visitor', most: placesPerNetwork, refuse: busy, before }, action);

export function createVisitorPasswordVerifier() {
  return {
    /** `turn` : { address, before }, voir password-work.mjs. */
    async derive(password, turn) {
      const value = visitorPassword(password, { creating: true });
      return inTurn(turn, async () => {
        const salt = randomBytes(saltBytes);
        const digest = await scrypt(value, salt, digestBytes, parameters);
        return { salt: salt.toString('hex'), digest: digest.toString('hex') };
      });
    },
    async verify(password, material, turn) {
      const value = visitorPassword(password);
      const { salt, digest } = material ?? {};
      if (typeof salt !== 'string' || !hexSalt.test(salt) || typeof digest !== 'string' || !hexDigest.test(digest)) return false;
      return inTurn(turn, async () => {
        const actual = await scrypt(value, Buffer.from(salt, 'hex'), digestBytes, parameters);
        return timingSafeEqual(actual, Buffer.from(digest, 'hex'));
      });
    },
  };
}
