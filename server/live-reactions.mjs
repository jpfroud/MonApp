import { invalid } from './validation.mjs';

const kinds = new Set(['approve', 'love', 'laugh', 'surprise', 'think', 'celebrate']);
/** Une personne réagit au plus une fois par intervalle ; une salle garde au plus ce nombre entre deux envois groupés. */
export const liveReactionLimits = { interval: 800, waiting: 300 };

export function requireLiveReaction(kind) {
  if (!kinds.has(kind)) throw invalid('Réaction inconnue.');
}
