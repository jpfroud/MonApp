import { invalid } from './validation.mjs';

/** Émojis d’une page qui n’annonce pas `reactionBursts` ; ceux des post-it restent les mêmes (server/sticky-reactions.mjs). */
const firstKinds = new Set(['approve', 'love', 'laugh', 'surprise', 'think', 'celebrate']);
const kinds = new Set([...firstKinds, 'applaud', 'sad', 'disapprove', 'confetti']);
/**
 * Une personne envoie au plus un message par intervalle ; `burst` compte les clics qu’il réunit. Une salle garde au plus
 * `waiting` personnes entre deux envois groupés. Une pluie de confettis attend la fin de la précédente.
 */
export const liveReactionLimits = { interval: 150, burst: 8, confetti: 3_000, waiting: 300 };

export function liveReactionInput({ kind, count = 1 }) {
  if (!kinds.has(kind)) throw invalid('Réaction inconnue.');
  if (!Number.isSafeInteger(count) || count < 1 || count > liveReactionLimits.burst || kind === 'confetti' && count > 1) throw invalid('Nombre de réactions invalide.');
  return { kind, ...(count > 1 && { count }) };
}

/** `last` : dernier envoi de cette personne, { at, confettiAt }. Rend le suivant, ou `null` si celui-ci vient trop tôt. */
export function paceReaction(last, kind, time) {
  if (last && (time - last.at < liveReactionLimits.interval || kind === 'confetti' && time - (last.confettiAt ?? -Infinity) < liveReactionLimits.confetti)) return null;
  return { at: time, confettiAt: kind === 'confetti' ? time : last?.confettiAt };
}

/** Ce qu’une page plus ancienne sait montrer : six émojis, un par message, les confettis avec 🎉. */
export const firstReactions = reactions => reactions.map(({ count, ...reaction }) => reaction.kind === 'confetti' ? { ...reaction, kind: 'celebrate' } : reaction)
  .filter(({ kind }) => firstKinds.has(kind));
