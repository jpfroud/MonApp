import { useCallback, useState } from 'react';

/** « Choisir plusieurs » : tant qu’il dure, chaque toucher ajoute ou retire un objet. Il s’arrête dès que le tableau n’est plus libre. */
export function useTapSelection(available: boolean) {
  const [wanted, setWanted] = useState(false);
  if (wanted && !available) setWanted(false);
  const start = useCallback(() => setWanted(true), []);
  const stop = useCallback(() => setWanted(false), []);
  return { active: wanted && available, start, stop };
}
