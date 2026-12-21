import { invalid, RequestError } from './validation.mjs';
import { omitRootMindMapBranchStyle } from './mind-map-branch-style.mjs';

function isNode(object) {
  return object?.type === 'rect' && object.mindMapParentId !== undefined;
}

function cycleError() {
  return invalid('Une carte mentale ne peut pas contenir de cycle.');
}

export function validateMindMapCreation(object, readBoardObject) {
  if (!isNode(object) || object.mindMapParentId === null) return;
  const seen = new Set([object.id]);
  let parentId = object.mindMapParentId;
  let direct = true;
  while (parentId !== null) {
    if (seen.has(parentId)) throw cycleError();
    const parent = readBoardObject(parentId);
    if (!isNode(parent)) {
      if (direct) throw new RequestError(409, 'object_not_found', 'Le nœud parent est indisponible sur ce tableau.');
      break;
    }
    seen.add(parentId);
    parentId = parent.mindMapParentId;
    direct = false;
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
