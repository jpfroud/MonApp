/** Dit si la page peut quitter le tableau. `leave` refait la demande si un enregistrement en cours suffisait à la retenir. */
export type LeaveGuard = (leave?: () => void) => boolean;

const patience = 1_500;
const modifiers = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock']);

/**
 * Un clic sur « Mes tableaux » juste après une phrase : la page part dès que le serveur a tout accepté, sans second clic. `failed` : un
 * refus est arrivé ou l’accès a changé. La page reste alors, avec le texte rendu et son avis. Un autre geste, une saisie rouverte ou une
 * réponse trop longue rendent la main, et `refuse` dit pourquoi. Rend de quoi abandonner l’attente sans un mot.
 */
export function leaveOnceSaved({ saved, waits, failed, told, leave, refuse }: {
  saved: () => boolean; waits: () => boolean; failed: () => boolean; /** Un avis ou un texte rendu le dit déjà, ou il n’y a plus rien à attendre. */ told: () => boolean; leave: () => void; refuse: () => void;
}) {
  const started = performance.now();
  /** Un refus vide la file avant de s’afficher : l’accord doit durer un tour de plus. */
  let settled = 0;
  const stop = () => {
    window.clearInterval(timer);
    window.removeEventListener('pointerdown', gesture, true);
    window.removeEventListener('keydown', gesture, true);
    window.removeEventListener('click', gesture, true);
  };
  const giveUp = () => { stop(); if (!saved() && !failed()) refuse(); };
  const gesture = (event: Event) => {
    if (event instanceof KeyboardEvent && (event.repeat || modifiers.has(event.key))) return;
    giveUp();
  };
  const timer = window.setInterval(() => {
    if (failed()) {
      stop();
      // Un texte réuni avec celui d’un autre repart sans rien dire : la page explique alors pourquoi elle reste.
      window.setTimeout(() => { if (!told()) refuse(); }, 100);
      return;
    }
    if (saved()) { if (++settled > 1) { stop(); leave(); } return; }
    settled = 0;
    if (!waits() || performance.now() - started > patience) giveUp();
  }, 50);
  window.addEventListener('pointerdown', gesture, true);
  window.addEventListener('keydown', gesture, true);
  // Une aide technique active parfois un bouton par un simple clic, sans appui.
  window.addEventListener('click', gesture, true);
  return stop;
}
