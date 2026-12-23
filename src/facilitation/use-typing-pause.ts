import { useEffect, useState } from 'react';

const typing = () => document.activeElement?.matches('textarea, input, select, [contenteditable="true"]') ?? false;

/** Vrai dès que la personne n’écrit pas : une fenêtre qui s’ouvre d’elle-même ne coupe pas une saisie. `delay` : première lecture, puis rythme. */
export function useTypingPause(delay: number, immediate = false) {
  const [paused, setPaused] = useState(() => immediate && !typing());
  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => { if (!typing()) setPaused(true); }, delay);
    return () => window.clearInterval(timer);
  }, [paused, delay]);
  return paused;
}
