import { useEffect, useRef, useState, type RefObject } from 'react';

/** Bas de l’écran qui rappelle la barre : la hauteur laissée libre sous une étape. */
const reach = 100;
const introductionMs = 4000;
const leaveMs = 1200;
/** Ce qui sort de la barre la garde affichée tant qu’on s’en sert. */
const companions = '.presentation, .board-popover, .board-context-menu, .side-panel, dialog';

/**
 * La barre s’efface quand on ne s’en sert pas et revient quand le pointeur descend vers elle, au toucher ou au clavier.
 * Sans survol possible, elle reste affichée. `held` la garde aussi : un compte à rebours, un volet ouvert au-dessus d’elle.
 */
export function useBarReveal(bar: RefObject<HTMLElement | null>, held: boolean) {
  const [hoverable] = useState(() => window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  const [recalled, setRecalled] = useState(true);
  const near = useRef(false);

  useEffect(() => {
    if (!hoverable) return;
    let hiding = 0;
    const keep = () => { window.clearTimeout(hiding); setRecalled(true); };
    const leave = (delay: number) => {
      window.clearTimeout(hiding);
      hiding = window.setTimeout(() => setRecalled(false), delay);
    };
    const move = (event: PointerEvent) => {
      const close = event.clientY >= window.innerHeight - reach
        || (event.target instanceof Element && event.target.closest(companions) !== null);
      if (close) keep();
      else if (near.current) leave(leaveMs);
      near.current = close;
    };
    const press = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') return;
      keep();
      leave(introductionMs);
    };
    const focus = (event: FocusEvent) => {
      const inside = (node: EventTarget | null) => node instanceof Element && bar.current?.contains(node) === true;
      if (event.type === 'focusin') {
        if (inside(event.target) && (event.target as Element).matches(':focus-visible')) keep();
      } else if (inside(event.target) && !inside(event.relatedTarget) && !near.current) leave(leaveMs);
    };
    leave(introductionMs);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerdown', press, true);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', focus);
    return () => {
      window.clearTimeout(hiding);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerdown', press, true);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', focus);
    };
  }, [bar, hoverable]);

  return { shown: recalled || held || !hoverable, hoverable };
}
