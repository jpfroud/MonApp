import { columnFloor, isPlanner } from './planner.mjs';
import { rotatedShapeBounds } from './shape-rotation.mjs';

const padding = 20;
const gap = 24;
const minimumWidth = 128;
const minimumHeight = 80;
export const gridAreaLimit = 199;

/** Place d’un objet posé sous les post-it ; un trait dessiné vers la gauche ou le haut a une taille négative. */
export function otherBox(object) {
  const { x, y, w, h } = rotatedShapeBounds(object);
  return { x: Math.min(x, x + w), y: Math.min(y, y + h), w: Math.abs(w), h: Math.abs(h) };
}

/** Sans le contenu des zones posées sous les post-it : une zone compte pour ce qu’elle dessine. */
function directOthers(others) {
  if (!others.some(({ type }) => type === 'frame')) return others;
  const ids = new Set(others.map(({ id }) => id));
  return others.filter(({ frameParentId }) => !ids.has(frameParentId));
}

const edges = objects => directOthers(objects).map(otherBox);

/** Blocs qui gardent leur forme : un groupe, une carte mentale entière, une zone et son contenu. */
function blocksOf(others) {
  const byId = new Map(others.map(object => [object.id, object]));
  const heads = new Map(others.map(({ id }) => [id, id]));
  const head = id => {
    let top = id;
    while (heads.get(top) !== top) top = heads.get(top);
    heads.set(id, top);
    return top;
  };
  const groups = new Map();
  for (const { id, groupId, mindMapParentId, frameParentId } of others) {
    if (groupId != null && !groups.has(groupId)) groups.set(groupId, id);
    for (const other of [groups.get(groupId), mindMapParentId, frameParentId]) if (byId.has(other)) heads.set(head(id), head(other));
  }
  return [...Map.groupBy(others, ({ id }) => head(id)).values()];
}

/** Post-it côte à côte dans une rangée. */
export function gridColumns(frame, notes) {
  const cellWidth = Math.max(1, ...notes.map(note => note.w));
  const w = Math.max(minimumWidth, frame.w, cellWidth + 2 * padding);
  return Math.max(1, Math.floor((w - 2 * padding + gap) / (cellWidth + gap)));
}

/**
 * Rangement des post-it. `below` est la ligne sous laquelle se tiennent les autres objets de la zone : elle ne dépend que des post-it.
 * `others`, déjà à leur place, n’étendent la zone que vers le bas.
 */
export function layoutGridArea(frame, notes, others = []) {
  const cellWidth = Math.max(1, ...notes.map(note => note.w));
  const w = Math.max(minimumWidth, frame.w, cellWidth + 2 * padding);
  const columns = gridColumns(frame, notes);
  const placements = [];
  let y = frame.y + padding;
  for (let offset = 0; offset < notes.length; offset += columns) {
    const row = notes.slice(offset, offset + columns);
    row.forEach(({ id }, column) => placements.push({ id, x: frame.x + padding + column * (cellWidth + gap), y }));
    y += Math.max(0, ...row.map(note => note.h)) + gap;
  }
  const h = Math.max(minimumHeight, columnFloor(frame), notes.length ? y - frame.y - gap + padding : minimumHeight,
    ...edges(others).map(box => box.y + box.h - frame.y + padding));
  return { w, h, placements, below: y };
}

/** Objet qu’une grille garde sous ses post-it. Un post-it s’y range toujours ; une autre grille n’y entre pas, ni un planificateur, fait de grilles. */
export const fitsUnderGrid = object => object.type !== 'sticky' && !(object.type === 'frame' && (object.gridArea || isPlanner(object)));

/** Aucun bloc ne remonte sur les post-it, et il descend sans se déformer ; l’arrondi d’un déplacement ne compte pas. */
export function keptBelow(others, below) {
  const lifted = blocksOf(others).flatMap(objects => {
    const top = Math.min(...edges(objects).map(box => box.y));
    return top < below - 1e-6 ? objects.map(({ id }) => [id, below - top]) : [];
  });
  if (!lifted.length) return others;
  const steps = new Map(lifted);
  return others.map(object => steps.has(object.id) ? { ...object, y: object.y + steps.get(object.id) } : object);
}

/** Les mêmes objets, d’un bloc, quand la grille ou la ligne sous ses post-it se déplace. */
export const carriedOthers = (others, from, to) => others.map(object =>
  ({ ...object, x: object.x + to.x - from.x, y: object.y + to.below - from.below }));

/**
 * Une zone libre devient une grille : ses autres objets se posent sous les post-it, sans les bandes vides qui séparaient leurs rangées.
 * Un bloc garde sa forme.
 */
export function gatheredOthers(others, below) {
  const units = blocksOf(others).map(objects => {
    const boxes = edges(objects);
    return { objects, top: Math.min(...boxes.map(box => box.y)), end: Math.max(...boxes.map(box => box.y + box.h)) };
  }).sort((a, b) => a.top - b.top);
  const shifts = new Map();
  let bottom = -Infinity;
  let shift = 0;
  for (const { objects, top, end } of units) {
    if (top >= bottom) shift = (bottom === -Infinity ? below : Math.min(top + shift, bottom + shift + gap)) - top;
    bottom = Math.max(bottom, end);
    for (const { id } of objects) shifts.set(id, shift);
  }
  return others.map(object => ({ ...object, y: object.y + shifts.get(object.id) }));
}

/**
 * Bloc des autres objets d’une zone qui devient une grille. Si `places` range déjà les post-it et tient les autres dessous, une annulation
 * rend une grille : chacun reprend sa place. Sinon, le bloc se resserre.
 */
export function othersUnderGrid(frame, notes, others, places) {
  const { placements, below } = layoutGridArea(frame, notes);
  const at = new Map(places.map(place => [place.id, place]));
  const near = (a, b) => Math.abs(a - b) <= 1e-6;
  const kept = others.map(object => ({ ...object, x: at.get(object.id)?.x ?? object.x, y: at.get(object.id)?.y ?? object.y }));
  const ranged = placements.length > 0 && placements.every(({ id, x, y }) => at.has(id) && near(at.get(id).x, x) && near(at.get(id).y, y))
    && keptBelow(kept, below) === kept;
  return ranged ? kept : gatheredOthers(others, below);
}

/** Largeur sous laquelle la grille couperait ses autres objets : son bord ne passe pas de ce côté-là. */
export const widthOfOthers = (frame, others) => Math.max(0, ...edges(others).map(box => box.x + box.w - frame.x + padding));

/** Abscisse d’un objet lâché dans une grille : entre ses bords. Rien s’il est plus large qu’elle. */
export function insideGrid(frame, box) {
  if (box.w > frame.w) return undefined;
  const margin = Math.min(padding, (frame.w - box.w) / 2);
  return Math.min(Math.max(box.x, frame.x + margin), frame.x + frame.w - margin - box.w);
}

/** Ligne où poser un objet lâché sur les post-it : sous ceux qui sont déjà là. */
export const underOthers = (below, others) => Math.max(below, ...edges(others).map(box => box.y + box.h + gap));
