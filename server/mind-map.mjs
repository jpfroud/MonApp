import { invalid, RequestError } from './validation.mjs';
import { mindMapDepthLimit, mindMapTooDeep } from './mind-map-link.mjs';
import { omitRootMindMapBranchStyle } from './mind-map-branch-style.mjs';

function isNode(object) {
  return object?.type === 'rect' && object.mindMapParentId !== undefined;
}

function cycleError() {
  return invalid('Une carte mentale ne peut pas contenir de cycle.');
}

/**
 * `parentOf` rend le parent d’un nœud sans relire son contenu. Un nœud neuf s’arrête à la profondeur d’un rattachement : sans borne,
 * chaque création remonterait toute la branche. Un nœud supprimé revient à sa place, même dans une carte plus profonde.
 */
export function validateMindMapCreation(object, readBoardObject, { parentOf = id => readBoardObject(id)?.mindMapParentId, restored = false } = {}) {
  if (!isNode(object) || object.mindMapParentId === null) return;
  if (object.mindMapParentId === object.id) throw cycleError();
  if (!isNode(readBoardObject(object.mindMapParentId))) {
    throw new RequestError(409, 'object_not_found', 'Le nœud parent est indisponible sur ce tableau.');
  }
  const seen = new Set([object.id]);
  for (let id = object.mindMapParentId; id != null; id = parentOf(id)) {
    if (seen.has(id)) throw cycleError();
    if (!restored && seen.size > mindMapDepthLimit) throw mindMapTooDeep();
    seen.add(id);
  }
}

export function normalizeMindMapArchive(objects, { parentsFirst = false } = {}) {
  if (!objects.some(isNode)) return objects;
  const indexed = new Map(objects.map(object => [object.id, object]));
  const normalized = objects.map(object => {
    if (!isNode(object) || object.mindMapParentId === null) return object;
    const parent = indexed.get(object.mindMapParentId);
    if (!parent) {
      const root = omitRootMindMapBranchStyle({ ...object, mindMapParentId: null });
      indexed.set(root.id, root);
      return root;
    }
    if (!isNode(parent)) throw invalid('Une branche doit relier deux nœuds de carte mentale.');
    return object;
  });

  const ordered = [];
  const visited = new Set();
  for (const object of normalized) {
    if (!isNode(object) || visited.has(object.id)) continue;
    const path = [];
    const pending = new Set();
    let current = object;
    while (current && !visited.has(current.id)) {
      if (pending.has(current.id)) throw cycleError();
      pending.add(current.id);
      path.push(current);
      current = indexed.get(current.mindMapParentId);
    }
    for (const node of path.reverse()) {
      visited.add(node.id);
      ordered.push(node);
    }
  }
  if (!parentsFirst) return normalized;
  let nextNode = 0;
  return normalized.map(object => isNode(object) ? ordered[nextNode++] : object);
}
