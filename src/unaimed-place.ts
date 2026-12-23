import { isGridArea } from './grid-area.ts';
import { shownPlace } from '../server/outline-covered-view.mjs';
import { isConnectionLine } from './connection-line.ts';
import { freePlace, type Place } from './free-place.ts';
import type { BoardObject, Point } from './model';

const holds = (outer: Place, inner: Place) => outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.w >= inner.x + inner.w && outer.y + outer.h >= inner.y + inner.h;
export const inside = holds;

/** Un objet verrouillé au moins aussi grand que cela, sous ce que l’on pose, sert de fond. */
const backdropScale = 4;

/**
 * Coin où poser un contenu ajouté sans viser : à côté de ce qui est déjà là. Une zone libre se remplit, une grande image de fond aussi ;
 * une liaison ne retient pas la place que son cadre entoure. `zones` : ce que l’on pose est une zone, qui n’en recouvre pas une autre.
 */
export function unaimedPlace(objects: readonly BoardObject[], box: Place, { view, limit, spacing = 0, zones = false, covers = [] }:
  { view?: Place; limit?: Place; spacing?: number; zones?: boolean; covers?: readonly BoardObject[] } = {}): Point {
  const taken: Place[] = covers.map(shownPlace);
  let zone: Place | undefined;
  const middle = { x: box.x + box.w / 2, y: box.y + box.h / 2, w: 0, h: 0 };
  for (const object of objects) {
    if (object.opacity === 0 || isConnectionLine(object)) continue;
    const raw = shownPlace(object);
    const place = { x: Math.min(raw.x, raw.x + raw.w), y: Math.min(raw.y, raw.y + raw.h), w: Math.abs(raw.w), h: Math.abs(raw.h) };
    const open = object.type === 'frame' && !isGridArea(object);
    if (open && !zones) {
      if (!object.locked && holds(place, middle) && (!zone || place.w * place.h < zone.w * zone.h)) zone = place;
      continue;
    }
    if (view && holds(place, view) || object.locked && !open && place.w * place.h >= backdropScale * box.w * box.h) continue;
    taken.push(place);
  }
  return freePlace(box, taken, { view, zone, limit, spacing, ...(spacing && { gap: spacing }) });
}
