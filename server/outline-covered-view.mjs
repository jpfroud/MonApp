import { rotatedShapeBounds } from './shape-rotation.mjs';

export const hiddenStepLabel = 'Étape masquée';
const nothing = { hidden: new Set(), panels: [] };

function bounds(object) {
  const { x, y, w, h } = rotatedShapeBounds(object);
  return { left: Math.min(x, x + w), right: Math.max(x, x + w), top: Math.min(y, y + h), bottom: Math.max(y, y + h) };
}

/** Tient en entier dans les bords d’une étape. */
export function isLaidOn(object, step) {
  const [inner, outer] = [bounds(object), bounds(step)];
  return inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;
}

/** Rideaux posés sur des étapes. `read` rend un objet du tableau à partir de son identifiant. */
export function drawCurtains(steps, read) {
  const areas = new Set(steps.filter(step => step.type === 'frame').map(step => step.id));
  const ids = steps.map(step => step.id);
  const known = new Set(ids);
  // Quatre bords par étape, à la suite : tout objet du tableau se compare à toutes les étapes masquées.
  const edges = Float64Array.from(steps.flatMap(step => { const { left, right, top, bottom } = bounds(step); return [left, right, top, bottom]; }));
  /** Contenu d’une zone masquée, à tout niveau. */
  const nested = object => {
    if (!areas.size) return false;
    const seen = new Set();
    for (let parent = object.frameParentId; parent && !seen.has(parent); parent = read(parent)?.frameParentId) {
      if (areas.has(parent)) return true;
      seen.add(parent);
    }
    return false;
  };
  /** Posé en entier sur une étape masquée. */
  const laid = object => {
    const { left, right, top, bottom } = bounds(object);
    for (let at = 0; at < edges.length; at += 4) {
      if (left >= edges[at] && right <= edges[at + 1] && top >= edges[at + 2] && bottom <= edges[at + 3] && ids[at / 4] !== object.id) return true;
    }
    return false;
  };
  const holds = object => nested(object) || laid(object);
  const covers = object => known.has(object.id) || holds(object);
  return { nested, laid, holds, has: id => known.has(id),
    /** Une liaison se cache avec l’un de ses bouts. */
    hides: object => covers(object) || [object.fromId, object.toId].some(id => {
      const end = id && read(id);
      return Boolean(end) && covers(end);
    }) };
}

/** Ce que les étapes masquées cachent : elles-mêmes, ce qu’elles portent et les liaisons qui y mènent. */
export function coveredView(objects, covers) {
  if (!covers?.length) return nothing;
  const index = new Map(objects.map(object => [object.id, object]));
  const steps = covers.flatMap(({ id }) => index.get(id) ?? []);
  if (!steps.length) return nothing;
  const { nested, laid, holds } = drawCurtains(steps, id => index.get(id));
  const hidden = new Set(steps.map(step => step.id));
  for (const object of objects) if (!hidden.has(object.id) && holds(object)) hidden.add(object.id);
  const ends = new Set(hidden);
  for (const { id, fromId, toId } of objects) if (ends.has(fromId) || ends.has(toId)) hidden.add(id);
  // Une étape masquée sous une autre garde son état, mais un seul rideau suffit à l’écran ; à places égales, celui de la première.
  const outer = steps.filter(step => !nested(step));
  const panels = outer.filter((step, rank) => !laid(step) || !outer.some((other, position) => other !== step && isLaidOn(step, other)
    && (position < rank || !isLaidOn(other, step))));
  return { hidden, panels };
}

/**
 * Vue remise à un lecteur sans compte : le contenu masqué ne quitte pas le serveur, une zone neutre tient sa place, sous un nom
 * qu’aucun objet ne peut porter. `scene` porte tout le tableau quand `objects` n’en est qu’une partie : ce qui touche une étape non publiée se cache aussi.
 */
export function concealCovered(objects, covers, scene = objects) {
  const { hidden, panels } = coveredView(scene, covers);
  const names = new Map(panels.map((step, rank) => [step.id, `_step-${rank + 1}`]));
  return { hidden, names, objects: hidden.size ? objects.flatMap(object => !hidden.has(object.id) ? object
    : names.has(object.id) ? { id: names.get(object.id), type: 'frame', ...rotatedShapeBounds(object), text: hiddenStepLabel, fill: '#dde6eb', stroke: '#a9bac5' }
      : []) : objects };
}
