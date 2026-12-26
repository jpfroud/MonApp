export const defaultMindMapBranchStyle = Object.freeze({
  stroke: '#438b87', strokeWidth: 2.5, linePattern: 'solid', lineStartArrow: 'none', lineEndArrow: 'none',
});

export const mindMapBranchStyleFields = Object.freeze(Object.keys(defaultMindMapBranchStyle));

/** Une couleur par branche partie du nœud principal, quand personne n'en a choisi. */
export const mindMapBranchColors = Object.freeze(['#2f66e8', '#d9413b', '#2f9e5b', '#7b52d3', '#ee7a2f', '#139a9a', '#d6478f', '#8a6414']);

function preferredColor(id) {
  let hash = 0;
  for (let index = 0; index < id.length; index++) hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  return hash % mindMapBranchColors.length;
}

/**
 * Style de chaque liaison, par nœud enfant. Rien n'est enregistré : la couleur vient de l'identifiant de la branche,
 * et de la première couleur encore libre autour du même nœud principal. Ajouter une branche ne recolore pas les autres.
 */
export function mindMapBranchStyles(objects) {
  const nodes = new Map();
  for (const object of objects) if (object.type === 'rect' && object.mindMapParentId !== undefined) nodes.set(object.id, object);
  const styles = new Map();
  if (!nodes.size) return styles;
  const taken = new Map();
  const automatic = new Map();
  const isRoot = id => nodes.get(id)?.mindMapParentId === null;
  const branchHead = (id, parentId) => !nodes.has(parentId) || isRoot(parentId);
  for (const [id, { mindMapParentId: parentId }] of nodes) {
    if (parentId === null || !branchHead(id, parentId)) continue;
    let used = taken.get(parentId);
    if (!used || used.size === mindMapBranchColors.length) taken.set(parentId, used = new Set());
    let rank = preferredColor(id);
    while (used.has(rank)) rank = (rank + 1) % mindMapBranchColors.length;
    used.add(rank);
    automatic.set(id, Object.freeze({ ...defaultMindMapBranchStyle, stroke: mindMapBranchColors[rank], lineEndArrow: 'arrow' }));
  }
  for (const [id, node] of nodes) {
    if (node.mindMapParentId === null) continue;
    // Le chemin parcouru garde sa réponse : une longue branche se lit une seule fois.
    const path = [];
    const seen = new Set();
    let current = id;
    while (current !== undefined && !automatic.has(current) && !seen.has(current)) {
      seen.add(current);
      path.push(current);
      current = nodes.get(current)?.mindMapParentId ?? undefined;
    }
    const style = automatic.get(current) ?? defaultMindMapBranchStyle;
    for (const step of path) automatic.set(step, style);
    styles.set(id, node.mindMapBranchStyle ?? automatic.get(id));
  }
  return styles;
}

export function sameMindMapBranchStyle(first, second) {
  if (first == null || second == null) return first == null && second == null;
  return mindMapBranchStyleFields.every(field => first[field] === second[field]);
}

export function omitRootMindMapBranchStyle(node) {
  if (node.type !== 'rect' || node.mindMapParentId == null) {
    delete node.mindMapBranchStyle;
    delete node.mindMapBranchLabel;
  }
  return node;
}

export function legacyMindMapBranchProjection(value) {
  if (Array.isArray(value)) return value.map(legacyMindMapBranchProjection);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key !== 'mindMapBranchStyle')
    .map(([key, member]) => [key, legacyMindMapBranchProjection(member)]));
}
