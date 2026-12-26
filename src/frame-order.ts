import { orderObjects } from './canvas-object-style.ts';
import type { BoardObject } from './model';
import { t } from './i18n/text.ts';

type Box = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Une zone se dessine toujours devant celle qui l’entoure, et une grille devant les zones libres, quel que soit leur calque. Quand cette
 * règle empêche une commande d’ordre de passer une zone devant ou derrière une autre, ce message le dit ; rien sinon. `againstId` limite la
 * question à une zone voisine.
 */
export function heldFrameOrder(objects: readonly BoardObject[], movedIds: ReadonlySet<string>, direction: 1 | -1, againstId?: string): string | undefined {
  const frames = orderObjects(objects.filter(object => object.type === 'frame'));
  const parents = new Map(frames.map(frame => [frame.id, frame.frameParentId]));
  const isWithin = (id: string, parentId: string) => {
    const met = new Set<string>();
    for (let above = parents.get(id); above != null && !met.has(above); above = parents.get(above)) {
      if (above === parentId) return true;
      met.add(above);
    }
    return false;
  };
  const held = frames.some((frame, rank) => movedIds.has(frame.id) && frames.some((other, otherRank) => !movedIds.has(other.id) && (!againstId || other.id === againstId)
    && direction * (otherRank - rank) > 0 && overlaps(frame, other) && !isWithin(frame.id, other.id) && !isWithin(other.id, frame.id)));
  if (!held) return undefined;
  return direction > 0 ? t('Les zones entourées et les zones en grille restent devant : cette zone les cacherait.')
    : t('Cette zone reste devant celle qui se trouve derrière elle, qui la cacherait.');
}
