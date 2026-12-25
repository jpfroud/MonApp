import { useEffect } from 'react';

/** Boutons des barres elles-mêmes, sans ceux des menus et volets qu’elles contiennent. */
const barButton = ':is(.bar-button, .tool-button):not([aria-haspopup], [aria-expanded])';
/** Ce qui garde ou reprend le clavier après la souris : mini-carte, et boutons dont le menu vient de se fermer. */
const holders = ':is(.canevif-minimap, .zoom-percent, .presence-avatar):not([aria-expanded="true"])';

/**
 * Un clic de souris sur une barre laisse le clavier au bouton, et les raccourcis du tableau se taisent. Le tableau le reprend,
 * sauf si le bouton ouvre un menu ou un volet. Au clavier, le focus reste sur le bouton ; au doigt, il n’y a rien à reprendre.
 */
export function useFocusReturn(focusBoard: () => void) {
  useEffect(() => {
    let mouse = false;
    const press = (event: PointerEvent) => { mouse = event.pointerType === 'mouse'; };
    // Sur `document`, donc après React : un volet ou une fenêtre qui vient de s’ouvrir a déjà pris le focus.
    const click = (event: MouseEvent) => {
      if (!mouse || event.detail === 0 || !(event.target instanceof Element)) return;
      const holder = document.activeElement;
      if (holder?.matches(holders)) { focusBoard(); return; }
      const button = event.target.closest(barButton);
      if (!button) return;
      if (holder === button || !holder || holder === document.body) focusBoard();
    };
    window.addEventListener('pointerdown', press, true);
    document.addEventListener('click', click);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      document.removeEventListener('click', click);
    };
  }, [focusBoard]);
}
