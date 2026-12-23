import { useEffect, useRef } from 'react';
import type { BoardView } from '../model';

/** Écran tourné ou fenêtre redimensionnée. */
export function useScreenChange(changed: () => void) {
  useEffect(() => {
    window.addEventListener('resize', changed);
    return () => window.removeEventListener('resize', changed);
  }, [changed]);
}

/** Dernière vue reçue de la personne suivie. Un geste immobilise le canevas : la vue est remontrée quand il se termine. */
export function useFollowedView(following: boolean, show: (view: BoardView) => void) {
  const latest = useRef<BoardView | null>(null);
  useEffect(() => {
    if (!following) return;
    let frame = 0;
    // À l’image suivante : un double-clic vise encore la vue où il s’est fait.
    const catchUp = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (latest.current) show(latest.current); });
    };
    // Le canevas prend sa nouvelle taille entre ces deux images.
    const refit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(catchUp);
    };
    window.addEventListener('resize', refit);
    window.addEventListener('pointerup', catchUp);
    window.addEventListener('pointercancel', catchUp);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', refit);
      window.removeEventListener('pointerup', catchUp);
      window.removeEventListener('pointercancel', catchUp);
    };
  }, [following, show]);
  return latest;
}
