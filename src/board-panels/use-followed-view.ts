import { useCallback, useEffect, useRef } from 'react';
import type { BoardView } from '../model';

/** Dernière vue reçue de la personne suivie. Un geste immobilise le canevas : la vue est remontrée quand il se termine. */
export function useFollowedView(following: boolean, show: (view: BoardView) => void) {
  const latest = useRef<BoardView | null>(null);
  const showLatest = useCallback(() => { if (latest.current) show(latest.current); }, [show]);
  useEffect(() => {
    if (!following) return;
    window.addEventListener('pointerup', showLatest);
    window.addEventListener('pointercancel', showLatest);
    return () => {
      window.removeEventListener('pointerup', showLatest);
      window.removeEventListener('pointercancel', showLatest);
    };
  }, [following, showLatest]);
  return latest;
}
