import { gridAreaLimit } from './grid-area-layout.mjs';
import { settleGridArea } from './grid-area-settle.mjs';
import { RequestError } from './validation.mjs';

const managed = () => new RequestError(409, 'grid_area_managed', 'Déplacez ou redimensionnez cet objet via sa zone en grille.');
export const gridAreaFull = () => new RequestError(409, 'grid_area_full', `Une zone en grille contient jusqu’à ${gridAreaLimit} post-it.`);
const locked = () => new RequestError(409, 'object_locked', 'Déverrouillez la zone en grille et ses post-it avant de les modifier.');

/**
 * Suppressions et ajouts de post-it dans une grille, écrits comme des opérations ordinaires.
 * `observe` autorise l’écriture, `settle` range ensuite la grille dans la même transaction : le résultat ne dépend pas
 * de l’état que l’auteur avait sous les yeux, et deux personnes peuvent agir en même temps.
 */
export function createGridAreaWrites({ readObject, readNotes, withPermits }) {
  const gridOf = (boardId, object) => {
    const parent = object.frameParentId ? readObject(boardId, object.frameParentId) : undefined;
    return parent?.gridArea ? parent : undefined;
  };

  function observe(boardId, operations) {
    const permits = new Set();
    const grids = new Set();
    const places = new Map();
    for (const { kind, object: created, objectId, gridPlace } of operations) {
      const object = kind === 'create' ? created : kind === 'delete' ? readObject(boardId, objectId) : undefined;
      const grid = object && gridOf(boardId, object);
      if (!grid) continue;
      if (grid.locked || object.locked) throw locked();
      if (kind === 'create' && (object.type !== 'sticky' || object.groupId || object.rotation)) throw managed();
      permits.add(object.id);
      grids.add(grid.id);
      if (gridPlace) places.set(object.id, gridPlace);
    }
    return grids.size ? { permits, grids, places } : undefined;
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
