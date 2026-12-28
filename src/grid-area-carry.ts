import type { BoardObject } from './model';
import { canOrganizeGridNote, expectNote, gridAreaSnapshot, isGridArea, type GridAreaPlan } from './grid-area.ts';
import { carriedOrder } from './grid-area-order.ts';
import { gridAreaLimit } from '../server/grid-area-layout.mjs';

type AreaPlacement = NonNullable<GridAreaPlan['areas'][number]['next']>;

/**
 * Le même geste sur les grilles à jour, ou rien s’il n’a plus de sens : quelqu’un a déplacé, redimensionné, renommé ou verrouillé
 * ce qu’il vise. Un post-it que la grille prenait en passant et qui a changé entre-temps reste dehors. Une grille ou un post-it à recréer se compare à sa suppression et ne se reporte pas.
 */
export function carriedGridPlan(plan: GridAreaPlan, objects: ReadonlyMap<string, BoardObject>, observedRevision: number): GridAreaPlan | undefined {
  const areas: GridAreaPlan['areas'] = [];
  let changes = false;
  const before = new Set(plan.areas.flatMap(({ expected }) => expected?.noteIds ?? []));
  const moves = plan.areas.some(({ expected, next }) => expected && next && (next.x !== expected.x || next.y !== expected.y || next.w !== expected.w));
  const lost = new Set(moves ? plan.notes.flatMap(({ id, expected, create }) => {
    const note = objects.get(id);
    const same = note && canOrganizeGridNote(note) && JSON.stringify(expectNote(note)) === JSON.stringify(expected);
    return create || same || before.has(id) ? [] : [id];
  }) : []);
  for (const { id, expected, next } of plan.areas) {
    const area = objects.get(id);
    if (!expected || !isGridArea(area) || area.locked) return undefined;
    const now = gridAreaSnapshot(area);
    const placement: AreaPlacement = { x: now.x, y: now.y, w: now.w, text: now.text, noteIds: now.noteIds };
    for (const field of ['x', 'y', 'w', 'text'] as const) {
      if (next && next[field] === expected[field]) continue;
      if (now[field] !== expected[field]) return undefined;
      if (next) Object.assign(placement, { [field]: next[field] });
      changes = true;
    }
    if (next) {
      placement.noteIds = carriedOrder(expected.noteIds, next.noteIds.filter(noteId => !lost.has(noteId)), now.noteIds);
      if (placement.noteIds.length > gridAreaLimit) return undefined;
      changes ||= placement.noteIds.length !== now.noteIds.length || placement.noteIds.some((noteId, index) => noteId !== now.noteIds[index]);
    }
    areas.push({ id, expected: now, next: next && placement });
  }
  if (!changes) return undefined;

  const planned = new Map(plan.notes.map(note => [note.id, note]));
  const ranged = new Set(areas.flatMap(({ expected }) => expected?.noteIds ?? []));
  const kept = new Set(areas.flatMap(({ next }) => next?.noteIds ?? []));
  const notes: GridAreaPlan['notes'] = [];
  for (const id of new Set([...ranged, ...kept])) {
    const before = planned.get(id);
    if (before?.remove || before?.create && before.deletedRevision !== undefined) return undefined;
    if (before?.create) {
      notes.push(before);
      continue;
    }
    const note = objects.get(id);
    if (!note || !canOrganizeGridNote(note)) return undefined;
    const expected = expectNote(note);
    // Un post-it pris hors des grilles du geste doit être resté où il était.
    if (!ranged.has(id) && JSON.stringify(expected) !== JSON.stringify(before?.expected)) return undefined;
    notes.push({ id, expected, ...(before?.tags && { tags: before.tags }), ...(!kept.has(id) && { outside: before?.outside ?? { x: note.x, y: note.y, parentId: null } }) });
  }
  return { observedRevision, areas, notes };
}

/** Le geste refusé, reporté dès que la page a reçu ce qui l’a fait refuser : la réponse peut devancer le message du tableau. */
export async function nextGridPlan(refused: GridAreaPlan, read: () => { objects: ReadonlyMap<string, BoardObject>; revision: number }) {
  const content = ({ areas, notes }: GridAreaPlan) => JSON.stringify([areas, notes]);
  for (let tries = 20; tries; tries -= 1) {
    const { objects, revision } = read();
    const plan = carriedGridPlan(refused, objects, revision);
    if (!plan || content(plan) !== content(refused)) return plan;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  return undefined;
}
