import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { heldForNow } from './keep-focus';

type Asked = { target: () => HTMLElement | null | undefined; preventScroll: boolean };

/** Personne n’a posé le clavier ailleurs : il est à la page, autour de la commande, sur un bouton éteint, ou gardé en attendant. */
function free(target: HTMLElement) {
  const active = document.activeElement;
  return !active || active.contains(target) || active.matches(':disabled') || heldForNow(active);
}

/**
 * Rend le clavier à une commande que le prochain affichage crée ou réactive, par exemple après la réponse du serveur.
 * À l’image suivante, sur une machine chargée, cet affichage peut ne pas être fait : la commande manque et le focus se perd.
 * À appeler avec les autres changements d’état, dans le même tour. Qui est parti écrire ailleurs pendant l’attente y reste.
 */
export function useFocusOnceDrawn() {
  const [asked, setAsked] = useState<Asked>();
  const done = useRef<Asked>(undefined);
  useLayoutEffect(() => {
    if (!asked || done.current === asked) return;
    const target = asked.target();
    if (target && !target.matches(':disabled')) {
      done.current = asked;
      if (free(target)) target.focus({ preventScroll: asked.preventScroll });
      return;
    }
    // Absente ou éteinte, la commande est attendue jusqu’au prochain geste.
    const drop = () => { done.current = asked; };
    window.addEventListener('pointerdown', drop, true);
    window.addEventListener('keydown', drop, true);
    return () => {
      window.removeEventListener('pointerdown', drop, true);
      window.removeEventListener('keydown', drop, true);
    };
  });
  return useCallback((target: Asked['target'], preventScroll = false) => setAsked({ target, preventScroll }), []);
}
