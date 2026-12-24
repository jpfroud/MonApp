import { aiObjectId } from '../../server/ai/object-mark.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { mermaidFlowchartObjects } from '../mermaid-layout.ts';
import { mermaidMindmapObjects } from '../mermaid-mindmap.ts';
import { mindMapNodeSize, type MindMapNode } from '../mind-map.ts';
import { placeMindMapBranch, resizeMindMapNode, type MindMapMoves } from '../mind-map-tools/branch-layout.ts';
import { stickyBatchPlacement } from '../sticky-batch.ts';
import type { BoardObject } from '../model';
import type { AiDiagram, AiTreeNode } from './ai-request';

/** Ce que l’IA propose, en objets ordinaires du tableau : chacun se modifie ensuite comme les autres. */
const newId = () => aiObjectId();

export const ideaNotes = (ideas: readonly string[], color: string): BoardObject[] =>
  stickyBatchPlacement(ideas, { x: 0, y: 0 }, color).objects.map(note => ({ ...note, id: newId() }));

export const treeObjects = (tree: readonly AiTreeNode[]): BoardObject[] =>
  mermaidMindmapObjects({ nodes: tree.map(node => ({ ...node, shape: 'rounded' as const })) }, newId);

export const diagramObjects = ({ nodes, edges }: AiDiagram): BoardObject[] =>
  mermaidFlowchartObjects({ direction: 'TB', nodes, edges: edges.map(edge => ({ ...edge, style: 'arrow' as const })) }, newId);

const columnWidth = 200, lineHeight = 22;
export function gridObject(rows: string[][]): BoardObject {
  const longest = Math.max(...rows.flat().map(cell => cell.length));
  return { id: newId(), type: 'table', x: 0, y: 0, w: rows[0].length * columnWidth, h: rows.length * (Math.max(1, Math.ceil(longest / 20)) * lineHeight + 22), text: serializeTableText(rows) };
}

/** Les nouveaux sous-nœuds à leur place, et les branches voisines qui s’écartent. Rien si l’un d’eux ne trouve pas de place. */
export function grownBranch(objects: readonly BoardObject[], nodeId: string, texts: readonly string[],
  { fixed, fit }: { fixed: (node: MindMapNode) => boolean; fit: (node: MindMapNode) => { w: number; h: number } }): { nodes: MindMapNode[]; moves: MindMapMoves } | undefined {
  const scene = new Map(objects.map(object => [object.id, object]));
  const added = new Set<string>();
  const moved = new Set<string>();
  const settled = (node: MindMapNode) => !added.has(node.id) && fixed(node);
  const shift = (moves: MindMapMoves) => {
    for (const [id, at] of moves) {
      scene.set(id, { ...scene.get(id)!, ...at });
      if (!added.has(id)) moved.add(id);
    }
  };
  for (const text of texts) {
    const id = newId();
    const placed = placeMindMapBranch(id, [...scene.values()], nodeId, 'child', { fixed: settled });
    if (!placed) return undefined;
    const node = { ...placed.node, text };
    shift(placed.moves);
    scene.set(id, node);
    added.add(id);
    const size = fit(node);
    if (size.w === mindMapNodeSize.w && size.h === mindMapNodeSize.h) continue;
    const grown = resizeMindMapNode([...scene.values()], id, size, settled);
    if (!grown) return undefined;
    shift(grown.moves);
    scene.set(id, { ...node, ...grown.box });
  }
  return { nodes: [...added].map(id => scene.get(id) as MindMapNode),
    moves: new Map([...moved].map(id => { const { x, y } = scene.get(id)!; return [id, { x, y }]; })) };
}
