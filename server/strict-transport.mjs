import { isIP } from 'node:net';

const standard = 30 * 24 * 60 * 60;
const longest = 2 * 365 * 24 * 60 * 60;

/**
 * En-tête qui demande au navigateur de ne plus revenir en clair, ou rien. Il vaut pour une adresse https publique, servie par Canevif avec
 * un certificat fourni ou par un relais. Pas avec le certificat que Canevif fabrique : le navigateur ne laisserait plus passer
 * l’avertissement qui permet d’entrer. Sans les sous-domaines, qui peuvent servir à autre chose.
 */
export function strictTransportSecurity(env) {
  const raw = env.CANEVIF_HSTS_SECONDS;
  const seconds = raw === undefined || raw === '' ? standard : Number(raw);
  if (raw && !/^\d{1,8}$/u.test(raw) || seconds > longest) {
    throw new Error('CANEVIF_HSTS_SECONDS doit être un nombre entier de secondes, de 0 (sans l’en-tête) à 63072000.');
  }
  if (!env.CANEVIF_PUBLIC_ORIGIN || !seconds) return null;
  const { protocol, hostname } = new URL(env.CANEVIF_PUBLIC_ORIGIN);
  const ownCertificate = env.CANEVIF_HTTPS === '1' && !env.CANEVIF_HTTPS_CERT_FILE;
  if (protocol !== 'https:' || ownCertificate || hostname === 'localhost' || hostname.endsWith('.localhost') || isIP(hostname.replace(/^\[|\]$/gu, ''))) return null;
  return `max-age=${seconds}`;
}
