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
 * une zone trop petite pour ce que l’on pose serait cachée dessous, on l’évite ;
 * une liaison ne retient pas la place que son cadre entoure. `zones` : ce que l’on pose est une zone, qui n’en recouvre pas une autre.
 * `gathers` : une zone ou une grille prend les post-it qu’elle recouvre, elle ne les évite pas. La zone d’atelier imposée contient forcément l’ajout.
 * `aimed` : la souris désigne la place ; un objet bien plus grand, dessous, reçoit le contenu au lieu de l’écarter.
 * `apart` : un fichier importé n’entre dans aucune zone ni aucun tableau, même plus grands que la vue.
 */
export function unaimedPlace(objects: readonly BoardObject[], box: Place, { view, limit, spacing = 0, zones = false, gathers = false, apart = false, aimed = false, covers = [] }:
  { view?: Place; limit?: Place; spacing?: number; zones?: boolean; gathers?: boolean; apart?: boolean; aimed?: boolean; covers?: readonly BoardObject[] } = {}): Point {
  const taken: Place[] = covers.map(shownPlace);
  let zone: Place | undefined;
  const middle = { x: box.x + box.w / 2, y: box.y + box.h / 2, w: 0, h: 0 };
  for (const object of objects) {
    if (object.opacity === 0 || isConnectionLine(object)) continue;
    const raw = shownPlace(object);
    const place = { x: Math.min(raw.x, raw.x + raw.w), y: Math.min(raw.y, raw.y + raw.h), w: Math.abs(raw.w), h: Math.abs(raw.h) };
    const open = object.type === 'frame' && !isGridArea(object);
    const cramped = (place.w < box.w || place.h < box.h) && !(limit && holds(place, limit));
    if (open && !zones && !apart && !cramped) {
      if (!object.locked && holds(place, middle) && (!zone || place.w * place.h < zone.w * zone.h)) zone = place;
      continue;
    }
    if (object.type === 'frame' && limit && holds(place, limit) || gathers && object.type === 'sticky') continue;
    if (open && cramped && !zones || apart && (open || object.type === 'table' || isGridArea(object))) {
      taken.push(place);
      continue;
    }
    if (view && holds(place, view) || (object.locked || aimed && holds(place, middle)) && !open && place.w * place.h >= backdropScale * box.w * box.h) continue;
    taken.push(place);
  }
  return freePlace(box, taken, { view, zone, limit, spacing, ...(spacing && { gap: spacing }) });
}
