import type { BoardObject, BoardOperation } from './model';
import { gridBelow, settleGridArea, type GridPlace } from '../server/grid-area-settle.mjs';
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
  if (!operations.some(operation => operation.kind === 'create' && operation.gridPlace)) return [...operations];
  // Les objets posés dessous reviennent après eux, quand la ligne sous les post-it est la bonne.
  const rank = (operation: BoardOperation) => operation.kind !== 'create' || operation.object.type === 'frame' ? -1
    : operation.object.type === 'sticky' ? operation.gridPlace?.index ?? -1 : Infinity;
  return [...operations].sort((left, right) => rank(left) - rank(right) || 0);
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
  const placed = new Set<string>();
  const read = (id: string) => confirmed.get(id);
  const grid = (id: string | null | undefined) => {
    const area = id ? read(id) : undefined;
    if (isGridArea(area)) grids.set(area.id, area);
    return isGridArea(area);
  };
  for (const operation of pending) {
    if (operation.kind === 'update') {
      const object = read(operation.objectId);
      if (!object || object.type === 'sticky' || object.gridArea) continue;
      const { x, y, h, rotation, frameParentId } = operation.patch;
      const moves = [x, y, h, rotation, frameParentId].some(value => value !== undefined);
      if (moves && [grid(object.frameParentId), grid(frameParentId)].some(Boolean) && [x, y, frameParentId].some(value => value !== undefined)) placed.add(object.id);
      continue;
    }
    const object = operation.kind === 'create' ? operation.object : read(operation.objectId);
    if (!grid(object?.frameParentId) || operation.kind !== 'create') continue;
    // Le serveur range les arrivées dans l’ordre où il les reçoit, même sans place demandée.
    if (operation.object.type === 'sticky') places.set(operation.object.id, operation.gridPlace);
    else placed.add(operation.object.id);
  }
  if (!grids.size) return undefined;
  const preview = new Map<string, Partial<Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>>>();
  for (const source of grids.values()) {
    // Une zone qui emporte la grille la montre déjà ailleurs.
    const seen = shown.find(object => object.id === source.id);
    if (!isGridArea(seen)) continue;
    const { patch, moves } = settleGridArea(seen, shown.filter(object => object.frameParentId === seen.id), places,
      { before: gridBelow(source, [...confirmed.values()].filter(object => object.frameParentId === source.id)), placed });
    if (patch) preview.set(seen.id, { h: patch.h });
    for (const { id, x, y } of moves) preview.set(id, { x, y });
  }
  return preview;
}
