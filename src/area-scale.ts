import { boardAreaScene, placedBoardMembers } from './board-areas.ts';
import { areaContentSelection, type AreaDrop, type AreaScene } from './frame-layout.ts';
import type { BoardObject } from './model';

type Place = Partial<Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>>;

/**
 * Zones d’une sélection et tout leur contenu, qui changent d’échelle ensemble. Rien si le geste en laisserait une partie sur place :
 * contenu verrouillé, ou grille, dont la place des post-it se calcule.
 */
export function scaledAreaContent(objects: readonly BoardObject[], ids: readonly string[]): BoardObject[] | undefined {
  const content = areaContentSelection(objects, ids);
  return content.some(object => object.locked || object.gridArea) ? undefined : content;
}

/**
 * Zone de chaque objet quand des zones changent de taille avec leur contenu. Leur contenu les suit ; les autres objets, et ces zones
 * elles-mêmes, se rangent d’après la place que chaque zone vient de prendre.
 */
export function scaledAreaMembers(scene: AreaScene, places: ReadonlyMap<string, Place>): Pick<AreaDrop, 'parents' | 'crowded'> {
  const placed = boardAreaScene([...scene.objects.values()].map(object => places.has(object.id) ? { ...object, ...places.get(object.id) } : object));
  return placedBoardMembers(placed, new Map([...places].filter(([id]) => !places.has(scene.objects.get(id)?.frameParentId ?? ''))));
}
