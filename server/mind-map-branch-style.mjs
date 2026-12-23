export const defaultMindMapBranchStyle = Object.freeze({
  stroke: '#438b87', strokeWidth: 2.5, linePattern: 'solid', lineStartArrow: 'none', lineEndArrow: 'none',
});

export const mindMapBranchStyleFields = Object.freeze(Object.keys(defaultMindMapBranchStyle));

export function mindMapBranchStyle(node) {
  return node.mindMapBranchStyle ?? defaultMindMapBranchStyle;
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
