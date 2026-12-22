import { rotatedShapeBounds } from './shape-rotation.mjs';

export const hiddenStepLabel = 'Étape masquée';
const nothing = { hidden: new Set(), panels: [] };

function holds(area, object) {
  const { x, y, w, h } = rotatedShapeBounds(object);
  return Math.min(x, x + w) >= area.x && Math.max(x, x + w) <= area.x + area.w
    && Math.min(y, y + h) >= area.y && Math.max(y, y + h) <= area.y + area.h;
}

/** Ce que les étapes masquées cachent : elles-mêmes, le contenu d’une zone et les liaisons qui y mènent. */
export function coveredView(objects, covers) {
  if (!covers?.length) return nothing;
  const index = new Map(objects.map(object => [object.id, object]));
  const steps = covers.flatMap(({ id }) => index.get(id) ?? []);
  if (!steps.length) return nothing;
  const areas = steps.filter(step => step.type === 'frame');
  const areaIds = new Set(areas.map(area => area.id));
  const covered = object => {
    const seen = new Set();
    for (let parent = object.frameParentId; parent && !seen.has(parent); parent = index.get(parent)?.frameParentId) {
      if (areaIds.has(parent)) return true;
      seen.add(parent);
    }
    return areas.some(area => area !== object && holds(area, object));
  };
  const hidden = new Set(steps.map(step => step.id));
  if (areas.length) for (const object of objects) if (!hidden.has(object.id) && covered(object)) hidden.add(object.id);
  const ends = new Set(hidden);
  for (const { id, fromId, toId } of objects) if (ends.has(fromId) || ends.has(toId)) hidden.add(id);
  // Une sous-étape masquée garde son état, mais le cache de sa zone suffit à l’écran.
  return { hidden, panels: steps.filter(step => !areas.length || !covered(step)) };
}

/** Vue remise à un lecteur sans compte : le contenu masqué ne quitte pas le serveur, une zone neutre tient sa place. */
export function concealCovered(objects, covers) {
  const { hidden, panels } = coveredView(objects, covers);
  const shown = new Set(panels.map(step => step.id));
  return { hidden, objects: hidden.size ? objects.flatMap(object => !hidden.has(object.id) ? object
    : shown.has(object.id) ? { id: object.id, type: 'frame', ...rotatedShapeBounds(object), text: hiddenStepLabel, fill: '#dde6eb', stroke: '#a9bac5' }
      : []) : objects };
}
