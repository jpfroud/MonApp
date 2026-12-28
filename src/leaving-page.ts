/** Temps laissé à une page qui s’en va. Au-delà, elle est restée : un téléchargement ou un départ abandonné. */
const patience = 10_000;

/**
 * Un refus rend un texte à la page, et l’ôte de ce qu’elle garde pour la suivante. Reçu alors qu’elle s’en va, il le perdrait :
 * il attend, avec tout ce qui le suit. La page suivante renvoie la modification, et reçoit elle-même le refus.
 */
export function refusalsWhileLeaving() {
  let until = 0;
  let late: (() => void)[] = [];
  return {
    /** La personne quitte ou recharge la page. */
    leaves() { until = performance.now() + patience; },
    /** Vrai si ce message attend ; `replay` le reprend si la page est restée. */
    holds(refusal: boolean, replay: () => void) {
      const left = until - performance.now();
      if (!late.length && (!refusal || left <= 0)) return false;
      if (!late.length) setTimeout(() => {
        const waiting = late;
        until = 0;
        late = [];
        for (const run of waiting) run();
      }, left);
      late.push(replay);
      return true;
    },
  };
}
