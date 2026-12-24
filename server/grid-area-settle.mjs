import { carriedOthers, keptBelow, layoutGridArea } from './grid-area-layout.mjs';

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

/** Contenu d’une zone, à tout niveau. */
export function contentOfArea(objects, areaId) {
  const children = Map.groupBy([...objects].filter(({ frameParentId }) => frameParentId != null), ({ frameParentId }) => frameParentId);
  const content = [...children.get(areaId) ?? []];
  const seen = new Set([areaId]);
  // Le parcours atteint aussi les zones ajoutées en route.
  for (const { id, type } of content) if (type === 'frame' && !seen.has(id)) {
    seen.add(id);
    content.push(...children.get(id) ?? []);
  }
  return content;
}

/** Post-it rangés d’un côté, de l’autre les objets posés dessous, contenu de leurs zones compris. */
export function gridMembers(members) {
  const areas = new Set(members.flatMap(({ id, type }) => type === 'frame' ? [id] : []));
  const [notes, others] = [[], []];
  for (const member of members) (member.type === 'sticky' && !areas.has(member.frameParentId) ? notes : others).push(member);
  return { notes, others };
}

/** Ligne sous les post-it, telle que la grille est rangée. */
export function gridBelow(grid, members) {
  const byId = new Map(members.map(member => [member.id, member]));
  return layoutGridArea(grid, grid.gridArea.noteIds.flatMap(id => byId.get(id) ?? [])).below;
}

/**
 * Ordre, taille et positions d’une grille pour ce qu’elle tient vraiment. `before` est la ligne d’avant l’écriture : les autres objets
 * en gardent la distance, sauf ceux que l’écriture vient de poser (`placed`).
 */
export function settleGridArea(grid, members, places, { before, placed = new Set() } = {}) {
  const { notes, others } = gridMembers(members);
  const byId = new Map(members.map(member => [member.id, member]));
  const noteIds = settledGridOrder(grid.gridArea.noteIds, notes.map(note => note.id), places);
  const ordered = noteIds.map(id => byId.get(id));
  const { below } = layoutGridArea(grid, ordered);
  // Une zone que l’écriture vient de poser l’a été avec son contenu.
  const isPlaced = object => {
    for (let item = object; item; item = byId.get(item.frameParentId)) if (placed.has(item.id)) return true;
    return false;
  };
  const carried = keptBelow(others.flatMap(object => before === undefined || isPlaced(object) ? [object]
    : carriedOthers([object], { x: 0, below: before }, { x: 0, below })), below);
  const { w, h, placements } = layoutGridArea(grid, ordered, carried);
  const settled = w === grid.w && h === grid.h && noteIds.length === grid.gridArea.noteIds.length
    && noteIds.every((id, index) => id === grid.gridArea.noteIds[index]);
  // L’arrondi d’un déplacement ne compte pas : réécrire tous les post-it ferait refuser l’annulation de leur auteur.
  const shifts = (from, to) => Math.abs(from - to) > 1e-6;
  return { patch: settled ? undefined : { w, h, gridArea: { version: 1, noteIds } },
    moves: [...placements, ...carried.map(({ id, x, y }) => ({ id, x, y }))]
      .filter(({ id, x, y }) => shifts(byId.get(id).x, x) || shifts(byId.get(id).y, y)) };
}
