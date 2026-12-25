import { useEffect, useState } from 'react';
import { writesInField } from '../typing/typed-keys.ts';

/** Sans geste depuis ce délai, une fenêtre qui s’ouvre d’elle-même n’avale ni clic, ni touche. */
const calmDelay = 700;
let last = Number.NEGATIVE_INFINITY;
let held = false;
if (typeof window !== 'undefined') {
  const gesture = () => { last = performance.now(); };
  window.addEventListener('pointerdown', () => { held = true; gesture(); }, true);
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { held = false; gesture(); }, true);
  // La molette ne compte pas : une fenêtre ouverte n’en avale rien.
  window.addEventListener('keydown', gesture, true);
}

export const writing = () => writesInField(document.activeElement);
const calm = () => !held && performance.now() - last >= calmDelay && !document.querySelector('[role="menu"]');

/** Appelle `run` tout de suite si la personne ne fait rien, sinon au premier moment calme. Rend de quoi y renoncer. */
export function whenCalm(run: () => void) {
  if (calm()) {
    run();
    return () => {};
  }
  const timer = window.setInterval(() => {
    if (!calm()) return;
    window.clearInterval(timer);
    run();
  }, 100);
  return () => window.clearInterval(timer);
}

/** Vrai dès que la personne n’écrit pas et ne fait aucun geste ; `asked` : elle vient de demander cette fenêtre, son propre clic ne compte pas. */
export function useCalm(asked: boolean) {
  const free = () => !writing() && (asked || calm());
  const [ready, setReady] = useState(free);
  useEffect(() => {
    if (ready) return;
    const timer = window.setInterval(() => { if (free()) setReady(true); }, 100);
    return () => window.clearInterval(timer);
  }, [ready, asked]);
  return ready;
}
