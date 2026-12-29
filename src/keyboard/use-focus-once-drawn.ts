import { useCallback, useLayoutEffect, useRef, useState } from 'react';

type Asked = { target: () => HTMLElement | null | undefined; ifLost: boolean };

const free = () => !document.activeElement || document.activeElement === document.body;

/**
 * Rend le clavier à une commande que le prochain affichage crée ou réactive, par exemple après la réponse du serveur.
 * À l’image suivante, sur une machine chargée, cet affichage peut ne pas être fait : la commande manque et le focus se perd.
 * À appeler avec les autres changements d’état, dans le même tour. Avec `ifLost`, seulement si plus rien n’a le clavier.
 */
export function useFocusOnceDrawn() {
  const [asked, setAsked] = useState<Asked>();
  const done = useRef<Asked>(undefined);
  const waited = useRef<Asked>(undefined);
  useLayoutEffect(() => {
    if (!asked || done.current === asked) return;
    const target = asked.target();
    // La personne a déjà posé le clavier ailleurs pendant l’attente : il y reste.
    if ((asked.ifLost || waited.current === asked) && !free() && document.activeElement !== target) { done.current = asked; return; }
    if (!target || target.matches(':disabled')) { waited.current = asked; return; }
    done.current = asked;
    target.focus({ preventScroll: true });
  });
  return useCallback((target: Asked['target'], ifLost = false) => setAsked({ target, ifLost }), []);
}
