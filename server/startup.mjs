/** Ce que la personne qui installe Canevif lit quand un réglage est faux : une phrase, pas une trace de programme. */

import { errorName } from './error-name.mjs';

const switches = ['CANEVIF_ACTIVITY_AUDIENCE', 'CANEVIF_AUDIENCE_QUIZ_RANKING', 'CANEVIF_BOARD_CALLS', 'CANEVIF_BOARD_NOTE_API',
  'CANEVIF_BOARD_RECORDING', 'CANEVIF_GENERAL_ACCESS_ACCOUNTS', 'CANEVIF_LIVE_BOARD_EMBEDS', 'CANEVIF_MIND_MAP_BRANCH_STYLES',
  'CANEVIF_SECURE_COOKIES', 'CANEVIF_VERSION_EMBEDS', 'CANEVIF_VISITOR_CONTRIBUTION', 'CANEVIF_VISITOR_HISTORY_V13_STYLES', 'CANEVIF_VISITOR_LINKS'];

/** Un « oui » ou un « true » n’ouvre rien : sans cette ligne, l’option resterait éteinte en silence. La valeur, inconnue, n’est pas recopiée. */
export const ignoredSwitches = env => switches.filter(name => !['', '0', '1'].includes(env[name] ?? ''))
  .map(name => `Canevif : ${name} n’est pas compris et reste sans effet. Écrire 1 pour activer, 0 pour laisser éteint.`);

export function listeningPort(value) {
  const port = Number(value?.trim() || '4173');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT doit être un nombre entre 0 et 65535.');
  return port;
}

/**
 * Combien de temps le programme reste en vie après la demande d’arrêt, sans plus écouter : une liaison neuve est alors refusée aussitôt. Parti trop tôt,
 * un pod reçoit encore des demandes que plus rien ne refuse, et leur auteur attend jusqu’à deux minutes (kubernetes/base/canevif.yaml).
 */
export function departureDelay(value) {
  const delay = Number(value?.trim() || '0');
  if (!Number.isInteger(delay) || delay < 0 || delay > 20_000) throw new Error('CANEVIF_DEPARTURE_MS doit être un nombre de millisecondes entre 0 et 20000.');
  return delay;
}

const listening = {
  EADDRINUSE: 'un autre programme utilise déjà ce port. L’arrêter, ou en choisir un autre avec PORT.',
  EACCES: 'ce port est réservé au système. En choisir un autre avec PORT, au-dessus de 1024.',
  EADDRNOTAVAIL: 'cette machine n’a pas cette adresse. Vérifier HOST.',
  ENOTFOUND: 'cette adresse est introuvable. Vérifier HOST.',
};

/** Un refus prévu se lit seul, avec son code s’il en a un. Une panne du programme garde sa trace, utile à qui la corrige. */
export function startupFailure(error, port) {
  if (error?.syscall === 'listen' || error?.syscall === 'getaddrinfo') {
    // À plusieurs pods, un second port s’ouvre avant celui des pages.
    const cause = error.syscall === 'listen' && port !== undefined && error.port !== port
      ? 'le port réservé aux autres pods ne s’ouvre pas. Vérifier CANEVIF_POD_PORT et CANEVIF_POD_IP.' : listening[error.code];
    if (cause) return `Canevif ne démarre pas : ${cause} (${error.code}, ${error.address ?? error.hostname ?? 'adresse par défaut'}${error.port === undefined ? '' : `:${error.port}`})`;
  }
  // Le message d’une panne de la base cite sa requête : sa trace suffit.
  if (error?.code === 'ERR_SQLITE_ERROR') return `Canevif ne démarre pas : ${errorName(error)}\n${error.stack.split('\n').filter(line => /^\s+at /u.test(line)).join('\n')}`;
  if (!(error instanceof Error) || error.constructor !== Error || error.syscall) return error;
  return `Canevif ne démarre pas : ${error.message}${typeof error.code === 'string' ? ` (${error.code})` : ''}`;
}
