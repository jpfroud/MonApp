import { places } from '../canvas-bounds.ts';
import { selectionBounds } from '../selection-scale.ts';
import { inside } from '../unaimed-place.ts';
import type { Place } from '../free-place.ts';
import type { BoardObject } from '../model';

/** Cadre à montrer quand un modèle tout juste posé dépasse la vue. Rien si l’on a regardé ailleurs pendant la pose. */
export function overflowingTemplate(objects: readonly BoardObject[], shown: Place | undefined): Place | undefined {
  if (!shown || !objects.length) return undefined;
  const box = selectionBounds(places(objects));
  const middle = { x: box.x + box.w / 2, y: box.y + box.h / 2, w: 0, h: 0 };
  return inside(shown, middle) && !inside(shown, box) ? box : undefined;
}
