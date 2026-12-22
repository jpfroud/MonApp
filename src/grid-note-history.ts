import type { BoardObject, BoardOperation } from './model';
import { settleGridArea, type GridPlace } from '../server/grid-area-settle.mjs';
import { isGridArea, staticGridArea, type GridAreaObject, type GridAreaPlan, type GridAreaPreview } from './grid-area.ts';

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

type AreaChange = { kind: 'create'; object: BoardObject } | { kind: 'delete'; objectId: string } | { kind: 'update' };

/** Une grille entière part ou revient par des opérations ordinaires. */
export function changesWholeGrid(change: AreaChange, read: ReadObject) {
  return change.kind === 'create' ? isGridArea(change.object) : change.kind === 'delete' && isGridArea(read(change.objectId));
}

/** Pour le serveur, une grille qui revient est une zone, accompagnée de l’ordre de ses post-it. */
export function gridOrderMessage(operation: BoardOperation) {
  return operation.kind === 'create' && isGridArea(operation.object)
    ? { ...operation, object: staticGridArea(operation.object), gridOrder: operation.object.gridArea.noteIds } : operation;
}

/** Ce lot retire des objets sans toucher à une zone : refusé en bloc, il peut repartir objet par objet. */
export function removesLooseObjects(undo: readonly ({ kind: 'create'; object: BoardObject } | { kind: 'update' | 'delete' })[]) {
  return undo.every(body => body.kind === 'create' && body.object.type !== 'frame');
}

/** Rétablis un par un, les post-it d’une grille reviennent de gauche à droite : chacun retrouve son voisin. */
export function orderGridReturns(operations: readonly BoardOperation[]): BoardOperation[] {
  const rank = (operation: BoardOperation) => operation.kind === 'create' ? operation.gridPlace?.index ?? -1 : -1;
  return [...operations].sort((left, right) => rank(left) - rank(right));
}

/** Places demandées par des créations refaites sous d’autres identifiants : `ids` donne, pour chaque objet, celui qui le remplace. */
export function recreatedGridPlaces(created: readonly ({ kind: 'create'; object: BoardObject; gridPlace?: GridPlace } | { kind: 'update' | 'delete' })[],
  ids: ReadonlyMap<string, string>): ReadonlyMap<string, GridPlace> {
  const renamed = (id: string) => ids.get(id) ?? id;
  return new Map(created.flatMap(body => body.kind === 'create' && body.gridPlace ? [[renamed(body.object.id),
    { ...body.gridPlace, after: body.gridPlace.after === null ? null : renamed(body.gridPlace.after) }] as const] : []));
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

/**
 * Rangement que le serveur va rendre pour les suppressions et les retours encore en route : l’auteur le voit sans attendre,
 * et un post-it qui revient ne recouvre pas celui qui avait pris sa place.
 */
export function pendingGridLayout(pending: Iterable<BoardOperation>, confirmed: ReadonlyMap<string, BoardObject>,
  shown: readonly BoardObject[]): GridAreaPreview | undefined {
  const grids = new Map<string, GridAreaObject>();
  const places = new Map<string, GridPlace | undefined>();
  const read = (id: string) => confirmed.get(id);
  for (const operation of pending) {
    if (operation.kind === 'update') continue;
    const grid = gridOfNote(operation.kind === 'create' ? operation.object : read(operation.objectId), read);
    if (!grid) continue;
    grids.set(grid.id, grid);
    // Le serveur range les arrivées dans l’ordre où il les reçoit, même sans place demandée.
    if (operation.kind === 'create') places.set(operation.object.id, operation.gridPlace);
  }
  if (!grids.size) return undefined;
  const preview = new Map<string, Partial<Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>>>();
  for (const grid of grids.values()) {
    const { patch, moves } = settleGridArea(grid, shown.filter(object => object.frameParentId === grid.id), places);
    if (patch) preview.set(grid.id, { h: patch.h });
    for (const { id, x, y } of moves) preview.set(id, { x, y });
  }
  return preview;
}
