import { isIP } from 'node:net';

const standard = 30 * 24 * 60 * 60;
const longest = 2 * 365 * 24 * 60 * 60;

/**
 * En-tête qui demande au navigateur de ne plus revenir en clair, ou rien. Il vaut pour une adresse https publique, servie par Canevif avec
 * un certificat fourni ou par un relais. Pas avec le certificat que Canevif fabrique : le navigateur ne laisserait plus passer
 * l’avertissement qui permet d’entrer. Ni pour une adresse IP ou un nom de réseau local : la règle vaut pour tous les ports du même nom,
 * et fermerait les autres outils de la machine. Sans les sous-domaines, qui peuvent servir à autre chose. Zéro demande l’oubli.
 */
/** Un nom sans point, ou d’une terminaison réservée à un réseau privé, à une machine ou à des essais. */
const localName = /^[^.]+$|\.(?:localhost|localdomain|local|lan|home|intranet|internal|private|corp|test|home\.arpa)$/iu;

export function strictTransportSecurity(env) {
  const raw = env.CANEVIF_HSTS_SECONDS;
  const seconds = raw === undefined || raw === '' ? standard : Number(raw);
  if (raw && !/^\d{1,8}$/u.test(raw) || seconds > longest) {
    throw new Error('CANEVIF_HSTS_SECONDS must be a whole number of seconds, from 0 to 63072000; 0 makes browsers forget the rule.');
  }
  if (!env.CANEVIF_PUBLIC_ORIGIN) return null;
  const { protocol, hostname } = new URL(env.CANEVIF_PUBLIC_ORIGIN);
  const name = hostname.replace(/^\[|\]$|\.$/gu, '');
  const ownCertificate = env.CANEVIF_HTTPS === '1' && !env.CANEVIF_HTTPS_CERT_FILE;
  if (protocol !== 'https:' || ownCertificate) return null;
  if (seconds && (isIP(name) || localName.test(name))) return null;
  return `max-age=${seconds}`;
}
