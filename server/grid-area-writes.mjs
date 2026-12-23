import { gridAreaLimit } from './grid-area-layout.mjs';
import { settleGridArea } from './grid-area-settle.mjs';
import { invalid, RequestError } from './validation.mjs';

/** Un seul geste ne déplace pas plus de post-it qu’une connexion n’écrit d’objets en une seconde. */
export const gridSettleLimit = 1200;
const sizeLimit = 1e6;
export const coordinateLimit = 1e8;

export const gridAreaManaged = () => new RequestError(409, 'grid_area_managed', 'Déplacez ou redimensionnez cet objet via sa zone en grille.');
export const gridAreaFull = () => new RequestError(409, 'grid_area_full', `Une zone en grille contient jusqu’à ${gridAreaLimit} post-it.`);
export const gridAreaTooLarge = () => new RequestError(409, 'grid_area_too_large', 'La zone en grille deviendrait trop grande ou sortirait des limites du tableau.');
const locked = () => new RequestError(409, 'object_locked', 'Déverrouillez la zone en grille et ses post-it avant de les modifier.');

// Ce qu’une grille peut ranger, et que toutes les copies du tableau savent relire.
export const fitsGrid = object => object.type === 'sticky' && object.w > 0 && object.h > 0 && !object.groupId && !object.rotation
  && !object.fromId && !object.toId && !Object.hasOwn(object, 'mindMapParentId');

/** Hors de ces bornes, la grille ou ses post-it ne se liraient plus : ni déplacement, ni copie du tableau. */
const outOfBounds = ({ x, y, w, h }) => Math.max(w, h) > sizeLimit || Math.max(x + w, y + h) > coordinateLimit;

/**
 * Suppressions et ajouts de post-it dans une grille, écrits comme des opérations ordinaires.
 * `observe` autorise l’écriture, `settle` range ensuite la grille dans la même transaction : le résultat ne dépend pas
 * de l’état que l’auteur avait sous les yeux, et deux personnes peuvent agir en même temps.
 */
export function createGridAreaWrites({ readObject, readNotes, withPermits, heldByUndo }) {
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
    // L’auteur d’une annulation garde la main sur ce qu’elle a retiré, quel que soit l’objet qui voudrait en reprendre l’identifiant.
    if ([...returned.keys()].some(id => heldByUndo(boardId, id))) throw gridAreaManaged();
    const permits = new Set([...removed, ...returned.keys()]);
    const grids = new Set(returned.keys());
    const filled = new Set(returned.keys());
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
        if (from && !leaves || to && !enters || enters && !fitsGrid({ ...note, ...patch })) throw gridAreaManaged();
        permits.add(objectId);
        continue;
      }
      const object = kind === 'create' ? created : read(objectId);
      const grid = object && gridNamed(object.frameParentId);
      if (!grid) continue;
      if (grid.locked || object.locked) throw locked();
      if (kind === 'create') {
        if (!fitsGrid(object) || heldByUndo(boardId, object.id)) throw gridAreaManaged();
        places.set(object.id, gridPlace);
        filled.add(grid.id);
      }
      permits.add(object.id);
      grids.add(grid.id);
    }
    return permits.size ? { permits, grids, filled, places } : undefined;
  }

  /** `write` enregistre une modification et rend sa trace ; rien n’est écrit pour une grille déjà en ordre. */
  function settle(boardId, { grids, filled, places }, write) {
    const updates = [];
    for (const id of grids) {
      const grid = readObject(boardId, id);
      if (!grid?.gridArea) continue;
      const notes = readNotes(boardId, grid);
      if (notes.length > gridAreaLimit) throw gridAreaFull();
      const { patch, moves } = settleGridArea(grid, notes, places);
      const settled = { ...grid, ...patch };
      // Une grille déjà hors bornes peut toujours s’alléger, mais elle ne reçoit plus rien.
      if ((filled.has(id) || settled.w > grid.w || settled.h > grid.h) && outOfBounds(settled)) throw gridAreaTooLarge();
      if (patch) updates.push({ objectId: id, patch });
      for (const { id: objectId, x, y } of moves) updates.push({ objectId, patch: { x, y } });
      if (updates.length > gridSettleLimit) throw invalid('Cette action déplacerait trop de post-it à la fois. Choisissez moins de zones en grille.');
    }
    return updates.length ? withPermits(boardId, updates.map(({ objectId }) => objectId), () => updates.map(write)) : [];
  }

  return { observe, settle };
}
