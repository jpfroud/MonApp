/** Écarts communs aux cartes construites à la main et aux cartes importées. */
export const mindMapColumnGap = 68;
export const mindMapRowGap = 24;

type Size = { w: number; h: number };
export type TreeNode = Size & { parent: number | null; depth: number };

/**
 * Range un arbre sans recouvrement, la racine en premier et chaque parent avant ses enfants. Une colonne par niveau, ou une rangée si
 * `vertical` ; chaque nœud est centré sur ses enfants. Rend le coin supérieur gauche de chaque nœud.
 */
export function layoutTree(nodes: readonly TreeNode[], { margin = 0, vertical = false } = {}) {
  const along = ({ w, h }: Size) => vertical ? h : w;
  const across = ({ w, h }: Size) => vertical ? w : h;
  const children: number[][] = nodes.map(() => []);
  const levels: number[] = [];
  for (const [index, node] of nodes.entries()) {
    if (node.parent !== null) children[node.parent].push(index);
    levels[node.depth] = Math.max(levels[node.depth] ?? 0, along(node));
  }
  let level = margin;
  const starts = levels.map(size => {
    const start = level;
    level += size + mindMapColumnGap;
    return start;
  });
  const spans = nodes.map(across);
  const below = nodes.map(() => 0);
  for (let index = nodes.length - 1; index >= 0; index--) {
    const group = children[index];
    if (!group.length) continue;
    below[index] = group.reduce((size, child) => size + spans[child], (group.length - 1) * mindMapRowGap);
    spans[index] = Math.max(spans[index], below[index]);
  }
  const bands = [margin];
  return nodes.map((node, index) => {
    let next = bands[index] + (spans[index] - below[index]) / 2;
    for (const child of children[index]) {
      bands[child] = next;
      next += spans[child] + mindMapRowGap;
    }
    const start = starts[node.depth], cross = bands[index] + (spans[index] - across(node)) / 2;
    return vertical ? { x: cross, y: start } : { x: start, y: cross };
  });
}
