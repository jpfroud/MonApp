import type { BoardObject } from './model';
import { frameBox, gridTitleBand } from '../server/frame-appearance.mjs';
import { fitsUnderGrid, gatheredOthers, gridAreaLimit, layoutGridArea } from '../server/grid-area-layout.mjs';
import { gridMembers } from '../server/grid-area-settle.mjs';
import { canOrganizeGridNote, isGridArea } from './grid-area.ts';

type AreaLayout = {
  x: number; y: number; w: number; h: number; parentId: string | null;
  /** Ordre d’une grille, ou `null` pour une zone libre. */
  noteIds: string[] | null;
  notes: { id: string; x: number; y: number }[];
};
export type AreaLayoutPlan = { observedRevision: number; areaId: string; expected: AreaLayout; next: AreaLayout };

/** Ordre de lecture : de haut en bas, puis de gauche à droite pour les post-it d’une même rangée. */
function readingOrder(notes: readonly BoardObject[]) {
  const rows: { bottom: number; notes: BoardObject[] }[] = [];
  for (const note of [...notes].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && note.y + note.h / 2 < row.bottom) row.notes.push(note);
    else rows.push({ bottom: note.y + note.h, notes: [note] });
  }
  return rows.flatMap(row => row.notes.sort((a, b) => a.x - b.x));
}

/** Prépare le passage d’une zone libre en grille, ou l’inverse, en gardant son identité. */
export function areaLayoutPlan(objects: ReadonlyMap<string, BoardObject>, observedRevision: number, areaId: string, keepsOthers = false): AreaLayoutPlan {
  const area = objects.get(areaId);
  if (area?.type !== 'frame' || area.locked) throw new Error('La zone est indisponible ou verrouillée.');
  const { notes, others } = gridMembers([...objects.values()].filter(object => object.frameParentId === areaId));
  const grid = isGridArea(area);
  if (!grid) {
    if (area.groupId) throw new Error('Dégroupez la zone pour la mettre en grille.');
    if (others.length && !keepsOthers) throw new Error('La grille range seulement des post-it. Sortez les autres objets de la zone.');
    if (others.some(object => object.type === 'frame')) throw new Error('Une grille ne contient pas d’autre zone. Sortez-la avant de changer la disposition.');
    if (!others.every(fitsUnderGrid)) throw new Error('Une grille ne contient pas de carte mentale. Sortez-la avant de changer la disposition.');
    if ([...notes, ...others].some(object => object.locked)) throw new Error('Déverrouillez les objets de la zone pour les ranger en grille.');
    const groups = new Set(others.flatMap(object => object.groupId ?? []));
    if (groups.size && [...objects.values()].some(object => object.groupId && groups.has(object.groupId) && object.frameParentId !== areaId)) {
      throw new Error('Un groupe dépasse de la zone. Rentrez-le en entier ou dégroupez-le.');
    }
    if (!notes.every(canOrganizeGridNote)) throw new Error('Dégroupez et redressez les post-it de la zone pour les ranger en grille.');
    if (notes.length > gridAreaLimit) throw new Error(`Une grille peut contenir jusqu’à ${gridAreaLimit} post-it.`);
  }
  const expected: AreaLayout = { x: area.x, y: area.y, w: area.w, h: area.h, parentId: area.frameParentId ?? null,
    noteIds: grid ? area.gridArea.noteIds : null, notes: [...notes, ...others].map(({ id, x, y }) => ({ id, x, y })) };
  if (grid) return { observedRevision, areaId, expected, next: { ...expected, ...frameBox(area), parentId: null, noteIds: null } };
  // Le haut de la zone ne bouge pas à l’écran : les post-it de la grille commencent sous le titre.
  const noteIds = readingOrder(notes).map(note => note.id);
  const y = area.y + gridTitleBand({ ...area, gridArea: { version: 1, noteIds } });
  return { observedRevision, areaId, expected, next: { ...expected, y, parentId: null, noteIds } };
}

/** Places que prendront la zone et ses post-it, pour savoir d’avance ce qui les recouvrira. Une zone redevenue libre garde les siennes. */
export function areaLayoutPlaces({ areaId, next }: AreaLayoutPlan, objects: ReadonlyMap<string, BoardObject>) {
  const places = new Map<string, Partial<Pick<BoardObject, 'x' | 'y' | 'w' | 'h' | 'gridArea'>>>();
  if (!next.noteIds) return places;
  const notes = next.noteIds.flatMap(id => objects.get(id) ?? []);
  const { others } = gridMembers(next.notes.flatMap(({ id }) => objects.get(id) ?? []));
  const gathered = gatheredOthers(others, layoutGridArea(next, notes).below);
  const { w, h, placements } = layoutGridArea(next, notes, gathered);
  places.set(areaId, { y: next.y, w, h, gridArea: { version: 1, noteIds: next.noteIds } });
  for (const { id, x, y } of [...placements, ...gathered]) places.set(id, { x, y });
  return places;
}
