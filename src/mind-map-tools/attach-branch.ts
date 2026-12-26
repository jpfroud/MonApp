import { isMindMapNode, type MindMapNode } from '../mind-map.ts';
import type { BoardObject, Point } from '../model';
import { attachedMindMapMoves, mindMapBranchIds, type MindMapMoves } from './branch-layout.ts';
import { t } from '../i18n/text.ts';

/** Branche tirée seule : `members` réunit le nœud pris et ses descendants, `target` le nœud sous le pointeur. */
export interface BranchDrag { id: string; parentId: string | null; members: ReadonlySet<string>; target?: string }

export function branchDrag(node: BoardObject | undefined, members: readonly string[]): BranchDrag | undefined {
  return isMindMapNode(node) && !node.locked ? { id: node.id, parentId: node.mindMapParentId, members: new Set(members) } : undefined;
}

/** Nœud, le plus haut dans l’ordre d’affichage, qui peut recevoir la branche à cet endroit. */
export function branchTarget(drag: BranchDrag, ordered: readonly BoardObject[], { x, y }: Point): string | undefined {
  for (let index = ordered.length - 1; index >= 0; index--) {
    const object = ordered[index];
    if (!isMindMapNode(object) || drag.members.has(object.id) || x < object.x || y < object.y || x > object.x + object.w || y > object.y + object.h) continue;
    return object.locked || object.id === drag.parentId ? undefined : object.id;
  }
  return undefined;
}

/** Places de la branche et de ses nouvelles voisines, ou la raison pour laquelle ce rattachement ne se fait pas. */
export function attachBranch(objects: readonly BoardObject[], nodeId: string, parentId: string, fixed: (node: MindMapNode) => boolean):
  { node: MindMapNode; moves: MindMapMoves } | { refusal: string } {
  const byId = new Map(objects.map(object => [object.id, object]));
  const node = byId.get(nodeId), parent = byId.get(parentId);
  if (!isMindMapNode(node) || !isMindMapNode(parent) || node.mindMapParentId === parentId) return { refusal: t('La carte mentale a changé. Vérifiez-la avant de réessayer.') };
  const branch = [...mindMapBranchIds(objects, [nodeId])];
  if (branch.includes(parentId)) return { refusal: t('Une branche ne peut pas se rattacher à elle-même.') };
  const moves = parent.locked || branch.some(id => fixed(byId.get(id) as MindMapNode)) ? undefined : attachedMindMapMoves(objects, nodeId, parentId, fixed);
  return moves ? { node, moves } : { refusal: t('Cette branche ne peut pas être rattachée ici.') };
}
