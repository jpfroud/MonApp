import { useCallback, useMemo, useState } from 'react';
import { placeObjects, type HeldGesture, type PlacedFields } from './held-gestures';
import type { BoardObject } from './model';

type Scene = { objects: BoardObject[]; layoutObjects?: readonly BoardObject[]; gridAreaPreview?: PlacedFields };

/** Geste montré en attendant son tour. */
export type ShownGesture = { redraw: (gesture: HeldGesture) => void; release: () => void };

/**
 * Le canevas montre et vise les places affichées : celles reçues, puis la grille en cours d’enregistrement, puis chaque geste retenu, dans
 * l’ordre. Sans rien en attente, il reçoit ses propriétés telles quelles.
 */
export function useHeldGestures<Props extends Scene>(received: Props) {
  const [held, setHeld] = useState<readonly HeldGesture[]>([]);
  const { objects, layoutObjects, gridAreaPreview } = received;
  const place = useMemo(() => {
    const layers = [...gridAreaPreview ? [gridAreaPreview] : [], ...held.map(({ changes }) => changes)].filter(({ size }) => size);
    return layers.length ? placeObjects(layers) : undefined;
  }, [gridAreaPreview, held]);
  const shownObjects = useMemo(() => place ? objects.map(place) : objects, [objects, place]);
  const shownLayout = useMemo(() => place && layoutObjects ? layoutObjects.map(place) : layoutObjects, [layoutObjects, place]);
  const hold = useCallback((gesture: HeldGesture): ShownGesture => {
    let shown = gesture;
    setHeld(held => [...held, gesture]);
    return {
      redraw(next) {
        const before = shown;
        shown = next;
        setHeld(held => held.map(item => item === before ? next : item));
      },
      release() {
        const before = shown;
        setHeld(held => held.filter(item => item !== before));
      },
    };
  }, []);
  return { props: place ? { ...received, objects: shownObjects, layoutObjects: shownLayout } : received, held, hold };
}
