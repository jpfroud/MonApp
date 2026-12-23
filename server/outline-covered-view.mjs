import { shownFrame } from './frame-appearance.mjs';
import { rotatedShapeBounds } from './shape-rotation.mjs';

export const hiddenStepLabel = 'Étape masquée';
const nothing = { hidden: new Set(), panels: [] };
/** Seule une liaison dépend de ses bouts. Tout autre objet qui en nomme un, par une requête fabriquée, ne se cache pas avec lui. */
const linkTypes = new Set(['line', 'arrow', 'connector']);
/** Deux bords alignés que l’on déplace ensemble ne diffèrent plus que d’un arrondi. */
const rounding = 1e-6;

/** Place d’un objet telle qu’on la voit, donc celle de son rideau : le titre d’une grille neuve, au-dessus de ses post-it, en fait partie. */
export const shownPlace = object => rotatedShapeBounds(shownFrame(object));

function bounds(object) {
  const { x, y, w, h } = shownPlace(object);
  return { left: Math.min(x, x + w), right: Math.max(x, x + w), top: Math.min(y, y + h), bottom: Math.max(y, y + h) };
}

const reach = ({ left, right, top, bottom }) => ({ left: left - rounding, right: right + rounding, top: top - rounding, bottom: bottom + rounding });
const within = (inner, outer) => inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;

/** Rideaux posés sur des étapes. `read` rend un objet du tableau à partir de son identifiant. */
export function drawCurtains(steps, read) {
  const areas = new Set(steps.filter(step => step.type === 'frame').map(step => step.id));
  const ids = steps.map(step => step.id);
  const known = new Set(ids);
  // Quatre bords par étape, à la suite : tout objet du tableau se compare à toutes les étapes masquées.
  const edges = Float64Array.from(steps.flatMap(step => { const { left, right, top, bottom } = reach(bounds(step)); return [left, right, top, bottom]; }));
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
  return { nested, laid, holds, covers, has: id => known.has(id),
    /** Une liaison se cache avec l’un de ses bouts. */
    hides: object => covers(object) || linkTypes.has(object.type) && [object.fromId, object.toId].some(id => {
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
  for (const { id, type, fromId, toId } of objects) if (linkTypes.has(type) && (ends.has(fromId) || ends.has(toId))) hidden.add(id);
  // Une étape masquée sous une autre garde son état, mais un seul rideau suffit à l’écran ; à places égales, celui de la première.
  const outer = steps.filter(step => !nested(step));
  const boxes = outer.map(bounds);
  const panels = outer.filter((step, rank) => !laid(step) || !boxes.some((box, position) => position !== rank && within(boxes[rank], reach(box))
    && (position < rank || !within(box, reach(boxes[rank])))));
  return { hidden, panels };
}

/** Un objet visible ne nomme aucun objet caché, ni le groupe qu’il partage avec lui : son identifiant en dirait déjà l’existence. */
function withoutHiddenLinks(object, hidden, hiddenGroups) {
  const shown = { ...object };
  for (const field of ['frameParentId', 'cardMirrorOf', 'prototypeTargetId', 'fromId', 'toId']) if (hidden.has(shown[field])) delete shown[field];
  if (hiddenGroups.has(shown.groupId)) delete shown.groupId;
  if (shown.prototypeBranch && Object.values(shown.prototypeBranch).some(id => hidden.has(id))) delete shown.prototypeBranch;
  if (shown.gridArea) shown.gridArea = { ...shown.gridArea, noteIds: shown.gridArea.noteIds.filter(id => !hidden.has(id)) };
  // Privé de son parent, un nœud de carte mentale devient une racine.
  if (hidden.has(shown.mindMapParentId)) {
    shown.mindMapParentId = null;
    delete shown.mindMapBranchStyle;
    delete shown.mindMapBranchLabel;
  }
  return shown;
}

/**
 * Vue remise à un lecteur sans compte : le contenu masqué ne quitte pas le serveur, une zone neutre tient sa place, sous un nom
 * qu’aucun objet ne peut porter. `scene` porte tout le tableau quand `objects` n’en est qu’une partie : ce qui touche une étape non publiée se cache aussi.
 */
export function concealCovered(objects, covers, scene = objects) {
  const { hidden, panels } = coveredView(scene, covers);
  const hiddenGroups = new Set(scene.flatMap(({ id, groupId }) => groupId && hidden.has(id) ? [groupId] : []));
  const names = new Map(panels.map((step, rank) => [step.id, `_step-${rank + 1}`]));
  return { hidden, names, objects: hidden.size ? objects.flatMap(object => !hidden.has(object.id) ? withoutHiddenLinks(object, hidden, hiddenGroups)
    : names.has(object.id) ? { id: names.get(object.id), type: 'frame', ...shownPlace(object), text: hiddenStepLabel, fill: '#dde6eb', stroke: '#a9bac5' }
      : []) : objects };
}
