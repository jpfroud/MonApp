import { fitsUnderGrid, gridAreaLimit } from './grid-area-layout.mjs';
import { gridBelow, gridMembers, settleGridArea } from './grid-area-settle.mjs';
import { invalid, RequestError } from './validation.mjs';
import { phrase } from './phrase.mjs';

/** Un seul geste ne déplace pas plus de post-it qu’une connexion n’écrit d’objets en une seconde. */
export const gridSettleLimit = 1200;
const sizeLimit = 1e6;
export const coordinateLimit = 1e8;

export const gridAreaManaged = () => new RequestError(409, 'grid_area_managed', 'Déplacez ou redimensionnez cet objet via sa zone en grille.');
export const gridAreaFull = () => new RequestError(409, 'grid_area_full', phrase('Une zone en grille contient jusqu’à {max} post-it.', { max: gridAreaLimit }));
export const gridAreaTooLarge = () => new RequestError(409, 'grid_area_too_large', 'La zone en grille deviendrait trop grande ou sortirait des limites du tableau.');
const locked = () => new RequestError(409, 'object_locked', 'Déverrouillez la zone en grille et ses post-it avant de les modifier.');

// Ce qu’une grille peut ranger, et que toutes les copies du tableau savent relire.
export const fitsGrid = object => object.type === 'sticky' && object.w > 0 && object.h > 0 && !object.groupId && !object.rotation
  && !object.fromId && !object.toId && !Object.hasOwn(object, 'mindMapParentId');

const placeFields = ['x', 'y', 'w', 'h', 'rotation', 'rotationActive', 'turned'];
const memberFields = [...placeFields, 'groupId', 'frameParentId'];

/** Hors de ces bornes, la grille ou ses post-it ne se liraient plus : ni déplacement, ni copie du tableau. */
const outOfBounds = ({ x, y, w, h }) => Math.max(w, h) > sizeLimit || Math.max(x + w, y + h) > coordinateLimit;

/**
 * Suppressions et ajouts de post-it dans une grille, et toute écriture sur les objets posés dessous, écrits comme des opérations ordinaires.
 * `observe` autorise l’écriture, `settle` range ensuite la grille dans la même transaction : le résultat ne dépend pas
 * de l’état que l’auteur avait sous les yeux, et deux personnes peuvent agir en même temps.
 */
export function createGridAreaWrites({ readObject, readMembers, holdsOthers, withPermits, heldByUndo }) {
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
    const placed = new Set();
    /** Un objet posé sous les post-it bouge, change de taille, entre ou sort comme dans une zone libre ; la grille s’ajuste ensuite. */
    function moveOther(object, patch) {
      const from = gridNamed(object.frameParentId);
      const to = patch.frameParentId === undefined ? from : gridNamed(patch.frameParentId);
      if (!from && !to) return;
      const crosses = from?.id !== to?.id;
      if (crosses && (object.locked || from?.locked || to?.locked)) throw locked();
      if (to && !fitsUnderGrid(object)) throw gridAreaManaged();
      permits.add(object.id);
      if (from) grids.add(from.id);
      if (!to) return;
      grids.add(to.id);
      if (crosses) filled.add(to.id);
      if (crosses || placeFields.some(field => patch[field] !== undefined)) placed.add(object.id);
    }
    for (const { kind, object: created, objectId, patch, gridPlace } of operations) {
      if (kind === 'update') {
        if (!memberFields.some(field => patch?.[field] !== undefined)) continue;
        const note = read(objectId);
        if (note && note.type !== 'sticky') {
          if (!note.gridArea) moveOther(note, patch);
          continue;
        }
        if (!permits.size || patch.frameParentId === undefined) continue;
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
        const note = object.type === 'sticky';
        if (!(note ? fitsGrid : fitsUnderGrid)(object) || heldByUndo(boardId, object.id)) throw gridAreaManaged();
        if (note) places.set(object.id, gridPlace);
        else placed.add(object.id);
        filled.add(grid.id);
      }
      permits.add(object.id);
      grids.add(grid.id);
    }
    if (!permits.size) return undefined;
    // Relevé avant l’écriture : le bloc du dessous garde ensuite sa distance aux post-it.
    const lines = new Map();
    for (const id of grids) {
      const grid = removed.has(id) || returned.has(id) ? undefined : read(id);
      if (grid?.gridArea && holdsOthers(boardId, id)) lines.set(id, gridBelow(grid, readMembers(boardId, grid)));
    }
    return { permits, grids, filled, places, placed, lines };
  }

  /** `write` enregistre une modification et rend sa trace ; rien n’est écrit pour une grille déjà en ordre. */
  function settle(boardId, { grids, filled, places, placed, lines }, write) {
    const updates = [];
    for (const id of grids) {
      const grid = readObject(boardId, id);
      if (!grid?.gridArea) continue;
      const members = readMembers(boardId, grid);
      if (gridMembers(members).notes.length > gridAreaLimit) throw gridAreaFull();
      const { patch, moves } = settleGridArea(grid, members, places, { before: lines.get(id), placed });
      const settled = { ...grid, ...patch };
      // Une grille déjà hors bornes peut toujours s’alléger, mais elle ne reçoit plus rien.
      if ((filled.has(id) || settled.w > grid.w || settled.h > grid.h) && outOfBounds(settled)) throw gridAreaTooLarge();
      if (patch) updates.push({ objectId: id, patch });
      for (const { id: objectId, x, y } of moves) updates.push({ objectId, patch: { x, y } });
      if (updates.length > gridSettleLimit) throw invalid('Cette action déplacerait trop d’objets à la fois. Choisissez moins de zones en grille.');
    }
    return updates.length ? withPermits(boardId, updates.map(({ objectId }) => objectId), () => updates.map(write)) : [];
  }

  return { observe, settle };
}
