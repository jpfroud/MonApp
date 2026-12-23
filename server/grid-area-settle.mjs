import { layoutGridArea } from './grid-area-layout.mjs';

/**
 * Ordre d’une grille après une écriture : les post-it présents gardent leur rang. Les nouveaux, donnés par `places` dans
 * l’ordre du geste, prennent la place demandée, sinon la fin.
 */
export function settledGridOrder(noteIds, memberIds, places = new Map()) {
  const members = new Set(memberIds);
  const order = noteIds.filter(id => members.has(id));
  const ranked = new Set(order);
  const added = [...new Set([...places.keys(), ...memberIds])].filter(id => members.has(id) && !ranked.has(id));
  const rank = id => places.get(id)?.index ?? Infinity;
  // Par rang croissant : un post-it rendu avec son voisin de gauche le trouve déjà en place.
  for (const id of added.sort((a, b) => rank(a) - rank(b) || 0)) {
    const place = places.get(id);
    const previous = place ? order.indexOf(place.after) : -1;
    const index = !place ? order.length : place.after === null ? 0 : previous >= 0 ? previous + 1 : Math.min(place.index, order.length);
    order.splice(index, 0, id);
  }
  return order;
}

/** Ordre, taille et positions d’une grille pour les post-it qu’elle tient vraiment. */
export function settleGridArea(grid, notes, places) {
  const byId = new Map(notes.map(note => [note.id, note]));
  const noteIds = settledGridOrder(grid.gridArea.noteIds, notes.map(note => note.id), places);
  const { w, h, placements } = layoutGridArea(grid, noteIds.map(id => byId.get(id)));
  const settled = w === grid.w && h === grid.h && noteIds.length === grid.gridArea.noteIds.length
    && noteIds.every((id, index) => id === grid.gridArea.noteIds[index]);
  return { patch: settled ? undefined : { w, h, gridArea: { version: 1, noteIds } },
    moves: placements.filter(({ id, x, y }) => byId.get(id).x !== x || byId.get(id).y !== y) };
}
