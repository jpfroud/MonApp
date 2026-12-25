import { useEffect, useRef } from 'react';
import type { BoardView } from '../model';

/** Écran tourné ou fenêtre redimensionnée. */
export function useScreenChange(changed: () => void) {
  useEffect(() => {
    window.addEventListener('resize', changed);
    return () => window.removeEventListener('resize', changed);
  }, [changed]);
}

/** Montre une vue suivie ; `still` dit, au moment de l’appliquer, si c’est encore la dernière : une vue plus récente, ou qui a repris la main, l’emporte. */
export type ShowFollowedView = (view: BoardView, still: () => boolean) => void;

/** Dernière vue reçue de la personne suivie. Un geste immobilise le canevas : la vue est remontrée quand il se termine. */
export function useFollowedView(following: boolean, show: ShowFollowedView) {
  const latest = useRef<BoardView | null>(null);
  useEffect(() => {
    if (!following) return;
    let frame = 0;
    // À l’image suivante : un double-clic vise encore la vue où il s’est fait.
    const catchUp = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const view = latest.current;
        if (view) show(view, () => latest.current === view);
      });
    };
    // Le canevas prend sa nouvelle taille entre ces deux images.
    const refit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(catchUp);
    };
    window.addEventListener('resize', refit);
    // Le volet d’appel réduit le tableau sans changer la fenêtre.
    const surface = document.querySelector('[data-testid="board-canvas"]');
    const observer = new ResizeObserver(refit);
    if (surface) observer.observe(surface);
    window.addEventListener('pointerup', catchUp);
    window.addEventListener('pointercancel', catchUp);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', refit);
      window.removeEventListener('pointerup', catchUp);
      window.removeEventListener('pointercancel', catchUp);
    };
  }, [following, show]);
  return latest;
}
