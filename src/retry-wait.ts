/**
 * Attente avant un nouvel essai, autour de `delay`. Le serveur s’arrête pour toutes ses pages à la fois : sans hasard, elles reviendraient toutes
 * dans la même seconde, à chaque essai, et la dernière attendrait pour rien.
 */
export const retryWait = (delay: number) => delay * (0.75 + Math.random() / 2);
