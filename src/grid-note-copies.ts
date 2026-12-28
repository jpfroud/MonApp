import { frameBox } from '../server/frame-appearance.mjs';
import { gridAreaLimit } from '../server/grid-area-layout.mjs';
import type { GridPlace } from '../server/grid-area-settle.mjs';
import { canOrganizeGridNote, gridAreaInsertionIndex, isGridArea, type GridAreaObject } from './grid-area.ts';
import type { BoardObject, Point } from './model';
import { t } from './i18n/text.ts';

/** Copies à créer, avec la place que chacune demande dans sa grille. */
export type GridCopies = { objects: BoardObject[]; places: ReadonlyMap<string, GridPlace> };

const joinsGrid = (object: BoardObject) => canOrganizeGridNote(object) && !Object.hasOwn(object, 'mindMapParentId');

/** Range `copies` en un bloc après `after`, ou en tête avec `null`. Chacune suit la précédente, que le serveur a déjà placée. */
function rangeAfter(grid: GridAreaObject, held: number, copies: readonly BoardObject[], after: string | null): GridCopies {
  if (held + copies.length > gridAreaLimit) throw new Error(t('Cette zone en grille est pleine.'));
  const known = after === null ? -1 : grid.gridArea.noteIds.indexOf(after);
  const rank = after !== null && known < 0 ? held : known + 1;
  const places = new Map<string, GridPlace>();
  let previous = after;
  for (const [offset, { id }] of copies.entries()) {
    places.set(id, { after: previous, index: Math.min(rank + offset, gridAreaLimit - 1) });
    previous = id;
  }
  return { objects: copies.map(copy => ({ ...copy, frameParentId: grid.id })), places };
}

const notesIn = (grid: GridAreaObject, scene: readonly BoardObject[]) => scene.filter(({ type, frameParentId }) => type === 'sticky' && frameParentId === grid.id);

/** Rang d’un post-it dans sa grille ; ceux que le serveur n’a pas encore rangés viennent après, dans l’ordre donné. */
const byRank = (grid: GridAreaObject, id: string) => { const rank = grid.gridArea.noteIds.indexOf(id); return rank < 0 ? Infinity : rank; };

/**
 * Doubler des post-it d’une grille : leurs copies y entrent, en un bloc après le dernier original. `sources` donne l’original
 * de chaque copie. Une grille verrouillée garde son contenu : la copie reste libre, comme toute autre.
 */
export function duplicateIntoGrids(copies: readonly BoardObject[], sources: ReadonlyMap<string, string>,
  scene: readonly BoardObject[]): GridCopies | undefined {
  const byId = new Map(scene.map(object => [object.id, object]));
  const groups = new Map<GridAreaObject, { copy: BoardObject; source: string }[]>();
  for (const copy of copies) {
    const source = sources.get(copy.id);
    const parentId = source === undefined ? undefined : byId.get(source)?.frameParentId;
    const grid = parentId ? byId.get(parentId) : undefined;
    if (source === undefined || !isGridArea(grid) || grid.locked || !joinsGrid(copy)) continue;
    groups.set(grid, [...groups.get(grid) ?? [], { copy, source }]);
  }
  if (!groups.size) return undefined;
  const placed = new Map<string, BoardObject>();
  const places = new Map<string, GridPlace>();
  for (const [grid, members] of groups) {
    members.sort((left, right) => byRank(grid, left.source) - byRank(grid, right.source) || 0);
    const held = notesIn(grid, scene).length;
    const ranged = rangeAfter(grid, held, members.map(({ copy }) => copy), members.at(-1)!.source);
    for (const object of ranged.objects) placed.set(object.id, object);
    for (const [id, place] of ranged.places) places.set(id, place);
  }
  // Les copies d’une même grille se créent dans l’ordre de leur place ; les autres gardent leur rang.
  const queue = [...placed.values()];
  return { objects: copies.map(copy => placed.has(copy.id) ? queue.shift()! : copy), places };
}

/**
 * Coller des post-it dans une grille. `at` est l’endroit désigné par « Coller ici » : la place est celle du pointeur. Sinon, ils
 * suivent le dernier post-it choisi, ou terminent la grille choisie, ou celle qui couvre `center`.
 * `cut` : grille d’où ils viennent d’être coupés, et la place qu’elle prenait : raccourcie depuis, elle les reprend là où ils étaient.
 * `mouse` : `center` est sous la souris ; une grille choisie qu’elle a quittée ne reçoit plus rien.
 */
export function pasteIntoGrid(copies: readonly BoardObject[], scene: readonly BoardObject[], selectedIds: readonly string[],
  center: Point, at?: Point, mouse = false, cut?: { id: string; box: { x: number; y: number; w: number; h: number } }): GridCopies | undefined {
  if (!copies.length || !copies.every(joinsGrid)) return undefined;
  const byId = new Map(scene.map(object => [object.id, object]));
  const open = (object?: BoardObject): object is GridAreaObject => isGridArea(object) && !object.locked;
  const holds = (box: { x: number; y: number; w: number; h: number }, { x, y }: Point) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  const former = cut && byId.get(cut.id);
  const under = (point: Point) => scene.filter(open).filter(grid => holds(frameBox(grid), point)).at(-1)
    ?? (cut && open(former) && former.x === cut.box.x && frameBox(former).y === cut.box.y && holds(cut.box, point) ? former : undefined);
  const selected = at ? [] : selectedIds.flatMap(id => byId.get(id) ?? []);
  const [first] = selected;
  const parents = new Set(selected.map(object => object.frameParentId));
  const chosen = selected.length === 1 && open(first) ? first : parents.size === 1 && first?.frameParentId ? byId.get(first.frameParentId) : undefined;
  const below = under(at ?? center);
  const grid = open(chosen) && (!mouse || below === chosen) ? chosen : below;
  if (!grid) return undefined;
  const notes = grid.gridArea.noteIds.flatMap(id => byId.get(id)?.frameParentId === grid.id ? byId.get(id)! : []);
  const held = notesIn(grid, scene).length;
  const members = chosen === grid && first !== grid ? selected.filter(({ type }) => type === 'sticky').sort((left, right) => byRank(grid, left.id) - byRank(grid, right.id) || 0) : [];
  const last = members.at(-1) ?? (at ? notes[gridAreaInsertionIndex(notes, at, grid) - 1] : notes.at(-1));
  return rangeAfter(grid, held, copies, last?.id ?? null);
}
