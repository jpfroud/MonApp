const surface = ({ w, h }) => w * h;
const surrounds = (outer, inner) => outer.x <= inner.x && outer.y <= inner.y
  && outer.x + outer.w >= inner.x + inner.w && outer.y + outer.h >= inner.y + inner.h;

/**
 * Rang de dessin de chaque zone, par identifiant : après sa zone parente, et après toute zone plus grande qui l’entoure. Verrouillée ou
 * en grille, une zone n’est pas rattachée à celle que l’on trace autour d’elle, dont le fond plein la cacherait.
 */
export function frameLevels(frames) {
  const known = new Map(frames.map(frame => [frame.id, frame]));
  const bySurface = [...frames].sort((a, b) => surface(b) - surface(a));
  const levels = new Map();

  /** Une zone rattachée à une autre se dessine après elle, même si elle est devenue plus grande. */
  function isWithin(frame, parentId) {
    const met = new Set();
    for (let id = frame.frameParentId; id != null && !met.has(id); id = known.get(id)?.frameParentId) {
      if (id === parentId) return true;
      met.add(id);
    }
    return false;
  }

  function level(frame) {
    const done = levels.get(frame.id);
    if (done !== undefined) return done;
    levels.set(frame.id, 0);
    const parent = known.get(frame.frameParentId);
    let depth = parent ? level(parent) + 1 : 0;
    const size = surface(frame);
    for (const other of bySurface) {
      if (surface(other) <= size) break;
      if (surrounds(other, frame) && !isWithin(other, frame.id)) depth = Math.max(depth, level(other) + 1);
    }
    levels.set(frame.id, depth);
    return depth;
  }

  // Les plus grandes d’abord : le rang de celles qui entourent une zone est déjà connu.
  for (const frame of bySurface) level(frame);
  return levels;
}
