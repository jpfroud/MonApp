import { useEffect, useRef, useState, type RefObject } from 'react';

/** Bas de l’écran qui rappelle la barre : la hauteur laissée libre sous une étape. */
const reach = 100;
const introductionMs = 4000;
const leaveMs = 1200;
/** Ce qui sort de la barre la garde affichée tant que le pointeur s’y trouve. */
const companions = '.presentation, .board-popover, .board-context-menu, .side-panel, dialog';

/**
 * La barre s’efface quand on ne s’en sert pas et revient quand le pointeur descend vers elle, au toucher ou au clavier.
 * Sans survol possible, elle reste affichée. `held` la garde aussi : un compte à rebours, un menu ou un volet ouvert au-dessus d’elle.
 */
export function useBarReveal(bar: RefObject<HTMLElement | null>, held: boolean) {
  const [hoverable] = useState(() => window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  const [recalled, setRecalled] = useState(true);
  const near = useRef(false);
  const shown = recalled || held || !hoverable;
  const visible = useRef(shown);
  visible.current = shown;

  useEffect(() => {
    if (!hoverable) return;
    let hiding = 0;
    let recalling = false;
    let keyboard = false;
    const inside = (node: EventTarget | null) => node instanceof Element && bar.current?.contains(node) === true;
    const keep = () => { window.clearTimeout(hiding); setRecalled(true); };
    const leave = (delay: number) => {
      window.clearTimeout(hiding);
      // Un bouton atteint au clavier reste visible ; la barre s’efface après l’avoir quitté.
      hiding = window.setTimeout(() => { if (!keyboard || !inside(document.activeElement)) setRecalled(false); }, delay);
    };
    const move = (event: PointerEvent) => {
      // Un doigt posé sur l’écran n’attend pas la barre : seul le toucher la rappelle, pour un moment.
      if (event.pointerType === 'touch') return;
      const close = event.clientY >= window.innerHeight - reach
        || (event.target instanceof Element && event.target.closest(companions) !== null);
      if (close) keep();
      else if (near.current) leave(leaveMs);
      near.current = close;
    };
    const exit = () => {
      if (near.current) leave(leaveMs);
      near.current = false;
    };
    const press = (event: PointerEvent) => {
      recalling = false;
      if (event.pointerType === 'mouse') return;
      recalling = !visible.current;
      keep();
      leave(introductionMs);
    };
    // Le toucher qui rappelle la barre ne choisit rien : il tomberait sur un bouton que la personne ne voyait pas.
    const tap = (event: MouseEvent) => {
      if (recalling && inside(event.target)) {
        event.preventDefault();
        event.stopPropagation();
      }
      if (event.type === 'click') recalling = false;
    };
    const focus = (event: FocusEvent) => {
      if (event.type === 'focusin') {
        keyboard = event.target !== bar.current && inside(event.target) && (event.target as Element).matches(':focus-visible');
        if (keyboard) keep();
      } else if (inside(event.target) && !inside(event.relatedTarget) && !near.current) leave(leaveMs);
    };
    leave(introductionMs);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('mousedown', tap, true);
    window.addEventListener('click', tap, true);
    document.documentElement.addEventListener('pointerleave', exit);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', focus);
    return () => {
      window.clearTimeout(hiding);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('mousedown', tap, true);
      window.removeEventListener('click', tap, true);
      document.documentElement.removeEventListener('pointerleave', exit);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', focus);
    };
  }, [bar, hoverable]);

  return { shown, hoverable };
}
