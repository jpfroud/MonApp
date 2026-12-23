import { fitsUnderGrid, insideGrid, layoutGridArea, otherBox, underOthers, type GridOther } from '../server/grid-area-layout.mjs';
import { gridMembers, settledGridOrder, type GridPlace } from '../server/grid-area-settle.mjs';
import { frameBox } from '../server/frame-appearance.mjs';
import type { BoardObject, Point } from './model';

type Box = { x: number; y: number; w: number; h: number };
type ReadObject = (id: string) => BoardObject | undefined;
type Grid = BoardObject & { gridArea: NonNullable<BoardObject['gridArea']> };

/** Un trait posé sur les post-it les annote : il ne descend pas sous eux. */
const annotates = ({ type }: BoardObject) => type === 'line' || type === 'connector' || type === 'pen';

export const fitsGridBlock = (objects: readonly BoardObject[]) => objects.length > 0 && objects.every(fitsUnderGrid);

/** Ligne sous les post-it de la grille. */
export function lineUnderNotes(grid: Grid, read: ReadObject) {
  return layoutGridArea(grid, grid.gridArea.noteIds.flatMap(id => read(id) ?? [])).below;
}

/** Vrai quand le milieu de l’objet tombe dans la grille telle qu’on la voit, titre compris. */
export function overGrid(grid: BoardObject, box: Box) {
  const seen = frameBox(grid);
  const [x, y] = [box.x + box.w / 2, box.y + box.h / 2];
  return x >= seen.x && x <= seen.x + seen.w && y >= seen.y && y <= seen.y + seen.h;
}

/**
 * Où se pose un objet lâché dans une grille : là où il est s’il est sous les post-it, sinon sous les objets déjà posés, ou en haut du bloc
 * quand il en faisait partie. Rien pour un trait qui annote les post-it ; `wide` pour un objet plus large que la grille.
 */
export function placeInGrid(grid: Grid, objects: readonly BoardObject[], box: Box, others: readonly GridOther[], read: ReadObject,
  { stays = false, still = false } = {}): Point | 'wide' | undefined {
  const below = lineUnderNotes(grid, read);
  const lower = box.y >= below - 1e-6;
  if (!lower && (still || objects.some(annotates))) return undefined;
  const x = insideGrid(grid, box);
  if (x === undefined) return stays ? { x: box.x, y: Math.max(box.y, below) } : 'wide';
  if (still && x !== box.x) return undefined;
  return { x, y: lower ? box.y : stays ? below : underOthers(below, others) };
}

export type GridLines = ReadonlyMap<string, { x: number; below: number }>;
type Guard = { x: number; y: number; parentId: string | null };
type Change = { kind: 'create'; object: BoardObject; gridPlace?: GridPlace } | { kind: 'delete'; objectId: string }
  | { kind: 'update'; objectId: string; patch: object; expectedFrameLayout?: Guard };
type Creation = Extract<Change, { kind: 'create' }>;

const patched = (change: Extract<Change, { kind: 'update' }>) => change.patch as Partial<Point> & { frameParentId?: string | null };

function gridNamed(id: string | null | undefined, read: ReadObject): Grid | undefined {
  const area = id ? read(id) : undefined;
  return area?.gridArea ? area as Grid : undefined;
}

/** Zones que ces changements lisent ou touchent, pour un objet qui n’est pas un post-it. */
function parentsOf(change: Change, read: ReadObject) {
  const object = change.kind === 'create' ? change.object : read(change.objectId);
  if (!object || object.type === 'sticky' || object.gridArea) return [];
  return [object.frameParentId, change.kind === 'update' ? patched(change).frameParentId : undefined];
}

/** Repères des grilles au moment d’un geste : une annulation plus tardive retrouve la même place sous les post-it. */
export function gridLinesOf(changes: readonly Change[], read: ReadObject): GridLines | undefined {
  const lines = new Map<string, { x: number; below: number }>();
  for (const id of new Set(changes.flatMap(change => parentsOf(change, read)))) {
    const grid = gridNamed(id, read);
    if (grid) lines.set(grid.id, { x: grid.x, below: lineUnderNotes(grid, read) });
  }
  return lines.size ? lines : undefined;
}

/** Les mêmes changements sur les grilles telles qu’elles sont devenues : des post-it ont pu y entrer ou en sortir depuis. */
export function carryGridLines<T extends Change>(changes: readonly T[], lines: GridLines | undefined, read: ReadObject): T[] {
  if (!lines) return [...changes];
  const returning = new Map(changes.filter((change): change is T & Creation => change.kind === 'create').map(change => [change.object.id, change as Creation]));
  const now = new Map<string, { x: number; below: number }>();
  const step = (id: string | null | undefined, after: boolean) => {
    const [seen, grid] = [id ? lines.get(id) : undefined, gridNamed(id, read)];
    if (!seen || !grid) return { x: 0, y: 0 };
    const key = `${grid.id} ${after}`;
    let line = now.get(key);
    if (!line) {
      // Des post-it qui reviennent par le même geste repoussent le bloc : la place d’arrivée en tient compte.
      const notes = after ? [...returning.values()].filter(({ object }) => object.type === 'sticky' && object.frameParentId === grid.id) : [];
      const order = settledGridOrder(grid.gridArea.noteIds, [...grid.gridArea.noteIds.filter(noteId => read(noteId)), ...notes.map(({ object }) => object.id)],
        new Map(notes.map(({ object, gridPlace }) => [object.id, gridPlace])));
      line = { x: grid.x, below: layoutGridArea(grid, order.flatMap(noteId => returning.get(noteId)?.object ?? read(noteId) ?? [])).below };
      now.set(key, line);
    }
    return { x: line.x - seen.x, y: line.below - seen.below };
  };
  const moved = <P extends Partial<Point>>(place: P, by: Point): P => ({ ...place,
    ...(place.x !== undefined && { x: place.x + by.x }), ...(place.y !== undefined && { y: place.y + by.y }) });
  // Une grille que le même geste déplace emporte son bloc : tout glisse du même pas, rien n’est à reporter.
  const sliding = new Set(changes.flatMap(change => change.kind === 'update' && gridNamed(change.objectId, read)
    && (patched(change).x !== undefined || patched(change).y !== undefined) ? [change.objectId] : []));
  return changes.map(change => {
    if (change.kind === 'delete') return change;
    if (change.kind === 'create') {
      if (change.object.type === 'sticky' || !change.object.frameParentId) return change;
      return { ...change, object: moved(change.object, step(change.object.frameParentId, true)) };
    }
    const object = read(change.objectId);
    if (!object || object.type === 'sticky' || object.gridArea) return change;
    if (object.frameParentId && sliding.has(object.frameParentId)) return change;
    const patch = patched(change);
    const parentId = patch.frameParentId === undefined ? object.frameParentId : patch.frameParentId;
    const guard = change.expectedFrameLayout;
    const from = step(guard?.parentId, false);
    const seen = guard && { x: guard.x + from.x, y: guard.y + from.y };
    // Seul le rangement a pu déplacer l’objet : bougé par quelqu’un, il garde sa place et l’annulation est refusée.
    const same = guard && guard.parentId !== null && lines.has(guard.parentId) && (object.frameParentId ?? null) === guard.parentId
      && Math.abs(object.x - seen!.x) < 1 && Math.abs(object.y - seen!.y) < 1;
    return { ...change, patch: moved(patch, step(parentId, true)),
      ...(same && { expectedFrameLayout: { ...guard, x: object.x, y: object.y } }) };
  });
}

/** Objets posés sous les post-it de la grille, dans une scène donnée. */
export const othersOf = (objects: Iterable<BoardObject>, gridId: string) =>
  gridMembers([...objects].filter(object => object.frameParentId === gridId)).others;

export { otherBox };
