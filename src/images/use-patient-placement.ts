import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/** `open` : se pose. `typing` et `closed` : attend. `refused` : le droit d’écrire a disparu. */
export type PlacementState = 'open' | 'typing' | 'closed' | 'refused';

const recheckEvery = 150;
/** Une reconnexion ordinaire ne mérite pas d’annonce ; une attente plus longue, si. */
const announceAfter = 1200;

type Placement<Item> = {
  /** Relu à chaque passage, sur l’état du moment. */
  state: (item: Item) => PlacementState;
  place: (item: Item) => void;
  /** Dit une fois que l’ajout attend, et pourquoi. */
  waiting: (state: 'typing' | 'closed') => void;
  refused: () => void;
  /** Nombre d’ajouts en attente, pour retenir la personne qui quitterait la page. */
  count: RefObject<number>;
};

/**
 * Pose un contenu dont la préparation a pris du temps. Ce qui se passe entre-temps — une saisie, une présentation, une coupure — le retarde
 * au plus ; seul un droit retiré l’abandonne, et le dit.
 */
export function usePatientPlacement<Item>(placement: Placement<Item>) {
  const current = useRef(placement);
  useLayoutEffect(() => { current.current = placement; });
  const queue = useRef<Item[]>([]);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  const since = useRef<{ state: PlacementState; at: number; said?: true }>(undefined);

  const settle = useCallback(() => {
    while (queue.current.length) {
      const { state: read, place, waiting, refused } = current.current;
      const state = read(queue.current[0]);
      if (state === 'refused') { queue.current = []; refused(); break; }
      if (state !== 'open') {
        if (since.current?.state !== state) since.current = { state, at: performance.now() };
        if (!since.current.said && (state === 'typing' || performance.now() - since.current.at > announceAfter)) { since.current.said = true; waiting(state); }
        break;
      }
      since.current = undefined;
      place(queue.current.shift()!);
    }
    current.current.count.current = queue.current.length;
    if (queue.current.length) timer.current ??= setInterval(settle, recheckEvery);
    else { clearInterval(timer.current); timer.current = undefined; since.current = undefined; }
  }, []);

  useEffect(() => () => { clearInterval(timer.current); timer.current = undefined; }, []);
  return useCallback((item: Item) => { queue.current.push(item); settle(); }, [settle]);
}
