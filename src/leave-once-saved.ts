/** Dit si la page peut quitter le tableau. `leave` refait la demande si un enregistrement en cours suffisait à la retenir. */
export type LeaveGuard = (leave?: () => void) => boolean;

const patience = 1_500;

/**
 * Un clic sur « Mes tableaux » juste après une phrase : la page part dès que le serveur a répondu, sans second clic. Un autre geste, une
 * saisie rouverte ou une réponse trop longue rendent la main, et la raison se dit. Rend de quoi abandonner l’attente.
 */
export function leaveOnceSaved({ saved, waits, leave, refuse }: { saved: () => boolean; waits: () => boolean; leave: () => void; refuse: () => void }) {
  const started = performance.now();
  const stop = () => {
    window.clearInterval(timer);
    window.removeEventListener('pointerdown', stop, true);
    window.removeEventListener('keydown', stop, true);
  };
  const timer = window.setInterval(() => {
    if (saved()) { stop(); leave(); } else if (!waits() || performance.now() - started > patience) { stop(); refuse(); }
  }, 50);
  window.addEventListener('pointerdown', stop, true);
  window.addEventListener('keydown', stop, true);
  return stop;
}
