import { useSyncExternalStore } from 'react';

function watchMedia(query: string) {
  return {
    matches: () => window.matchMedia(query).matches,
    subscribe(listener: () => void) {
      const media = window.matchMedia(query);
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    },
  };
}
const compact = watchMedia('(max-width: 839px)');
const phone = watchMedia('(max-width: 599px)');
const touch = watchMedia('(pointer: coarse)');
export const isTouchScreen = touch.matches;
export const isCompactBoard = compact.matches;

/** Vrai sur un écran étroit, où la barre d’outils passe en bas du tableau. */
export function useCompactBoard() {
  return useSyncExternalStore(compact.subscribe, compact.matches);
}

/** Vrai quand le doigt est le pointeur principal : les textes disent « Touchez ». */
export function useTouchScreen() {
  return useSyncExternalStore(touch.subscribe, touch.matches);
}

/** Vrai sur un téléphone tenu droit : un volet y prend toute la largeur. */
export function usePhoneBoard() {
  return useSyncExternalStore(phone.subscribe, phone.matches);
}
