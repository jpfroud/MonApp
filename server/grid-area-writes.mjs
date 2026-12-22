import { gridAreaLimit } from './grid-area-layout.mjs';
import { settleGridArea } from './grid-area-settle.mjs';
import { RequestError } from './validation.mjs';

const managed = () => new RequestError(409, 'grid_area_managed', 'Déplacez ou redimensionnez cet objet via sa zone en grille.');
export const gridAreaFull = () => new RequestError(409, 'grid_area_full', `Une zone en grille contient jusqu’à ${gridAreaLimit} post-it.`);
const locked = () => new RequestError(409, 'object_locked', 'Déverrouillez la zone en grille et ses post-it avant de les modifier.');
const canBeRanged = object => object.type === 'sticky' && !object.groupId && !object.rotation;

/**
 * Suppressions et ajouts de post-it dans une grille, écrits comme des opérations ordinaires.
 * `observe` autorise l’écriture, `settle` range ensuite la grille dans la même transaction : le résultat ne dépend pas
 * de l’état que l’auteur avait sous les yeux, et deux personnes peuvent agir en même temps.
 */
export function createGridAreaWrites({ readObject, readNotes, withPermits }) {
  /** Grilles qui partent ou reviennent avec ces opérations : elles seules rendent ou reprennent un post-it par son rattachement. */
  function changedGrids(read, operations) {
    const removed = new Set();
    const returned = new Map();
    for (const { kind, object, objectId } of operations) {
      if (kind === 'create' && object.gridArea) returned.set(object.id, object);
      const area = kind === 'delete' ? read(objectId) : undefined;
      if (!area?.gridArea) continue;
      if (area.locked) throw locked();
      removed.add(objectId);
    }
    return { removed, returned };
  }

  function observe(boardId, operations) {
    const known = new Map();
    const read = id => {
      if (!known.has(id)) known.set(id, readObject(boardId, id));
      return known.get(id);
    };
    const { removed, returned } = changedGrids(read, operations);
    const gridNamed = id => {
      const area = id ? returned.get(id) ?? read(id) : undefined;
      return area?.gridArea ? area : undefined;
    };
    const permits = new Set([...removed, ...returned.keys()]);
    const grids = new Set(returned.keys());
    const places = new Map();
    for (const { kind, object: created, objectId, patch, gridPlace } of operations) {
      if (kind === 'update') {
        if (!permits.size || patch?.frameParentId === undefined) continue;
        const note = read(objectId);
        const [from, to] = [gridNamed(note?.frameParentId), gridNamed(patch.frameParentId)];
        const leaves = from && removed.has(from.id);
        const enters = to && returned.has(to.id);
        if (!note || !leaves && !enters) continue;
        if (note.locked) throw locked();
        // Une grille qui ne bouge pas garde ses post-it et n’en reçoit aucun par ce chemin.
        if (from && !leaves || to && !enters || enters && !canBeRanged(note)) throw managed();
        permits.add(objectId);
        continue;
      }
      const object = kind === 'create' ? created : read(objectId);
      const grid = object && gridNamed(object.frameParentId);
      if (!grid) continue;
      if (grid.locked || object.locked) throw locked();
      if (kind === 'create' && !canBeRanged(object)) throw managed();
      permits.add(object.id);
      grids.add(grid.id);
      if (gridPlace) places.set(object.id, gridPlace);
    }
    return permits.size ? { permits, grids, places } : undefined;
  }

  /** `write` enregistre une modification et rend sa trace ; rien n’est écrit pour une grille déjà en ordre. */
  function settle(boardId, { grids, places }, write) {
    const updates = [];
    for (const id of grids) {
      const grid = readObject(boardId, id);
      if (!grid?.gridArea) continue;
      const notes = readNotes(boardId, grid);
      if (notes.length > gridAreaLimit) throw gridAreaFull();
      const { patch, moves } = settleGridArea(grid, notes, places);
      if (patch) updates.push({ objectId: id, patch });
      for (const { id: objectId, x, y } of moves) updates.push({ objectId, patch: { x, y } });
    }
    return updates.length ? withPermits(boardId, updates.map(({ objectId }) => objectId), () => updates.map(write)) : [];
  }

  return { observe, settle };
}
