import type { BoardObject } from './model';
import { frameBox, gridTitleBand } from '../server/frame-appearance.mjs';
import { fitsUnderGrid, othersUnderGrid, gridAreaLimit, layoutGridArea } from '../server/grid-area-layout.mjs';
import { contentOfArea, gridMembers } from '../server/grid-area-settle.mjs';
import { canOrganizeGridNote, isGridArea } from './grid-area.ts';
import { t } from './i18n/text.ts';
import { fitsGridBlock, gridAbove } from './grid-others.ts';

type AreaLayout = {
  x: number; y: number; w: number; h: number; parentId: string | null;
  /** Ordre d’une grille, ou `null` pour une zone libre. */
  noteIds: string[] | null;
  notes: { id: string; x: number; y: number }[];
};
export type AreaLayoutPlan = { observedRevision: number; areaId: string; expected: AreaLayout; next: AreaLayout };

const surrounds = (area: BoardObject, { x, y, w, h }: BoardObject) => x >= area.x && y >= area.y && x + w <= area.x + area.w && y + h <= area.y + area.h;

/** Ordre de lecture : de haut en bas, puis de gauche à droite pour les post-it d’une même rangée. */
export function readingOrder<Box extends Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>>(notes: readonly Box[]) {
  const rows: Box[][] = [];
  // Un reste de calcul ne change pas l’ordre : ranger deux fois ne bouge plus rien.
  const place = (value: number) => Math.round(value * 1000);
  for (const note of [...notes].sort((a, b) => place(a.y) - place(b.y) || a.x - b.x)) {
    const first = rows.at(-1)?.[0];
    // Petite ou grande, une note est dans la rangée quand le milieu de l’une tombe dans l’autre.
    if (first && (note.y + note.h / 2 < first.y + first.h || first.y + first.h / 2 > note.y)) rows.at(-1)!.push(note);
    else rows.push([note]);
  }
  return rows.flatMap(row => row.sort((a, b) => place(a.x) - place(b.x)));
}

/** Prépare le passage d’une zone libre en grille, ou l’inverse, en gardant son identité. */
export function areaLayoutPlan(objects: ReadonlyMap<string, BoardObject>, observedRevision: number, areaId: string, keepsOthers = false, blocks = false): AreaLayoutPlan {
  const area = objects.get(areaId);
  if (area?.type !== 'frame' || area.locked) throw new Error(t('La zone est indisponible ou verrouillée.'));
  const { notes, others } = gridMembers(contentOfArea(objects.values(), areaId));
  const grid = isGridArea(area);
  if (!grid) {
    if (area.groupId) throw new Error(t('Dégroupez la zone pour la mettre en grille.'));
    if (others.length && !keepsOthers) throw new Error(t('La grille range seulement des post-it. Sortez les autres objets de la zone.'));
    if (gridAbove(area.id, id => objects.get(id))) throw new Error(t('Une grille n’en contient pas d’autre. Sortez cette zone avant de changer sa disposition.'));
    const direct = others.filter(object => object.frameParentId === areaId);
    if (!blocks && direct.some(object => object.type === 'frame')) throw new Error(t('Une grille ne contient pas d’autre zone. Sortez-la avant de changer la disposition.'));
    if (others.length && !blocks && !fitsGridBlock(others)) throw new Error(t('Une grille ne contient pas de carte mentale. Sortez-la avant de changer la disposition.'));
    const areas = others.filter(object => object.type === 'frame');
    if (!direct.every(fitsUnderGrid) || areas.length && [...objects.values()].some(object => object.gridArea && areas.some(frame => surrounds(frame, object)))) {
      throw new Error(t('Une grille n’en contient pas d’autre. Sortez la zone qui porte une grille avant de changer la disposition.'));
    }
    if ([...notes, ...others].some(object => object.locked)) throw new Error(t('Déverrouillez les objets de la zone pour les ranger en grille.'));
    const inside = new Set(others.map(({ id }) => id));
    const groups = new Set(others.flatMap(object => object.groupId ?? []));
    if (groups.size && [...objects.values()].some(object => object.groupId && groups.has(object.groupId) && !inside.has(object.id))) {
      throw new Error(t('Un groupe dépasse de la zone. Rentrez-le en entier ou dégroupez-le.'));
    }
    if (!notes.every(canOrganizeGridNote)) throw new Error(t('Dégroupez et redressez les post-it de la zone pour les ranger en grille.'));
    if (notes.length > gridAreaLimit) throw new Error(t('Une grille peut contenir jusqu’à {gridAreaLimit} post-it.', { gridAreaLimit }));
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
  const gathered = othersUnderGrid(next, notes, others, next.notes);
  const { w, h, placements } = layoutGridArea(next, notes, gathered);
  places.set(areaId, { y: next.y, w, h, gridArea: { version: 1, noteIds: next.noteIds } });
  for (const { id, x, y } of [...placements, ...gathered]) places.set(id, { x, y });
  return places;
}
