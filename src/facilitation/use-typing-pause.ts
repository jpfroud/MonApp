import { useEffect, useState } from 'react';
import { writesInField } from '../typing/typed-keys.ts';

/** Un objet seulement sélectionné garde un champ prêt pour la première lettre : la personne n’écrit pas encore. */
const typing = () => writesInField(document.activeElement);
const gestures = ['pointerdown', 'pointerup', 'pointercancel', 'keydown', 'wheel'];
const pace = 100;

/**
 * Vrai dès que la personne marque une pause : une fenêtre qui s’ouvre d’elle-même ne coupe ni une saisie, ni un menu, ni une suite de clics,
 * dont elle avalerait le suivant. `delay` : calme demandé. `immediate` : sans attendre, si la personne n’écrit pas déjà.
 */
export function useTypingPause(delay: number, immediate = false) {
  const [paused, setPaused] = useState(() => immediate && !typing());
  useEffect(() => {
    if (paused) return;
    let last = performance.now();
    let held = false;
    const act = ({ type }: Event) => {
      last = performance.now();
      if (type === 'pointerdown') held = true;
      if (type === 'pointerup' || type === 'pointercancel') held = false;
    };
    for (const type of gestures) window.addEventListener(type, act, { capture: true, passive: true });
    const timer = window.setInterval(() => {
      if (!held && performance.now() - last >= delay && !typing() && !document.querySelector('[role="menu"]')) setPaused(true);
    }, pace);
    return () => {
      window.clearInterval(timer);
      for (const type of gestures) window.removeEventListener(type, act, { capture: true });
    };
  }, [paused, delay]);
  return paused;
}
