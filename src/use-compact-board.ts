import { useSyncExternalStore } from 'react';

const compactBoardMedia = '(max-width: 839px)';
export const isCompactBoard = () => window.matchMedia(compactBoardMedia).matches;

function subscribe(listener: () => void) {
  const media = window.matchMedia(compactBoardMedia);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

/** Vrai sur un écran étroit, où la barre d’outils passe en bas du tableau. */
export function useCompactBoard() {
  return useSyncExternalStore(subscribe, isCompactBoard);
}
