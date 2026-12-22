import type { BoardObject, BoardOperation } from './model';
import type { GridPlace } from '../server/grid-area-settle.mjs';
import { isGridArea, type GridAreaObject, type GridAreaPlan } from './grid-area.ts';

type ReadObject = (id: string) => BoardObject | undefined;

export function gridOfNote(object: BoardObject | undefined, read: ReadObject): GridAreaObject | undefined {
  const parent = object?.frameParentId ? read(object.frameParentId) : undefined;
  return isGridArea(parent) ? parent : undefined;
}

/** Place de chaque post-it dans sa grille, à rendre si sa suppression est annulée : après son voisin de gauche, sinon à son rang. */
export function gridPlaces(ids: Iterable<string>, read: ReadObject): ReadonlyMap<string, GridPlace> {
  const places = new Map<string, GridPlace>();
  const orders = new Map<string, string[]>();
  for (const id of ids) {
    const grid = gridOfNote(read(id), read);
    if (!grid) continue;
    // Une suppression encore en route a déjà quitté la grille aux yeux de son auteur.
    const order = orders.get(grid.id) ?? grid.gridArea.noteIds.filter(noteId => read(noteId)?.frameParentId === grid.id);
    orders.set(grid.id, order);
    const index = order.indexOf(id);
    if (index >= 0) places.set(id, { after: order[index - 1] ?? null, index });
  }
  return places;
}

/** Rétablis un par un, les post-it d’une grille reviennent de gauche à droite : chacun retrouve son voisin. */
export function orderGridReturns(operations: readonly BoardOperation[]): BoardOperation[] {
  const rank = (operation: BoardOperation) => operation.kind === 'create' ? operation.gridPlace?.index ?? -1 : -1;
  return [...operations].sort((left, right) => rank(left) - rank(right));
}

/**
 * Une étape de rangement désigne les post-it tels qu’ils étaient. Ceux que cette page a supprimés puis rétablis depuis
 * restent les mêmes pour leur auteur : l’étape vise alors leur création la plus récente.
 */
export function followRecreatedNotes(plan: GridAreaPlan, created: ReadonlyMap<string, number>): GridAreaPlan {
  const notes = plan.notes.map(note => {
    const revision = created.get(note.id);
    if (revision === undefined || !note.expected || note.remove || revision <= (note.expectedCreatedRevision ?? plan.observedRevision)) return note;
    return { ...note, expectedCreatedRevision: revision };
  });
  return notes.every((note, index) => note === plan.notes[index]) ? plan : { ...plan, notes };
}
