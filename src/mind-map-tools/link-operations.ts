import type { MindMapNode } from '../mind-map';
import type { BoardObject, BoardOperation } from '../model';

type Update<T> = T extends { kind: 'update' } ? Omit<T, 'id'> : never;
export type MindMapLinkBody = Update<BoardOperation>;
type LinkUpdate = MindMapLinkBody & { expectedMindMapLink: NonNullable<MindMapLinkBody['expectedMindMapLink']> };
type Label = NonNullable<BoardObject['mindMapBranchLabel']>;

export const mindMapLabelLength = 512;

export function isMindMapLink(operation: { kind: string } | undefined): operation is LinkUpdate {
  return operation?.kind === 'update' && (operation as MindMapLinkBody).expectedMindMapLink !== undefined;
}

/** Écrit, place ou retire l’étiquette de la liaison qui mène à ce nœud. Rien si elle ne change pas. */
export function labelMindMapBranch(node: MindMapNode, change: Partial<{ text: string; labelPosition: number | null }>, observedRevision: number): MindMapLinkBody | undefined {
  const label = node.mindMapBranchLabel ?? null;
  const text = (change.text ?? label?.text ?? '').trim().slice(0, mindMapLabelLength);
  const position = change.labelPosition === undefined ? label?.labelPosition : change.labelPosition ?? undefined;
  const next: Label | null = text ? { text, ...(position !== undefined && { labelPosition: position }) } : null;
  if (node.mindMapParentId === null || next?.text === label?.text && next?.labelPosition === label?.labelPosition) return;
  return { kind: 'update', objectId: node.id, patch: { mindMapBranchLabel: next },
    expectedMindMapLink: { observedRevision, parentId: node.mindMapParentId, label } };
}

export function attachMindMapNode(node: MindMapNode, parentId: string, observedRevision: number): MindMapLinkBody {
  return { kind: 'update', objectId: node.id, patch: { mindMapParentId: parentId },
    expectedMindMapLink: { observedRevision, parentId: node.mindMapParentId } };
}

export function invertMindMapLink({ objectId, patch, expectedMindMapLink: { observedRevision, parentId, label } }: LinkUpdate): MindMapLinkBody {
  return label === undefined
    ? { kind: 'update', objectId, patch: { mindMapParentId: parentId }, expectedMindMapLink: { observedRevision, parentId: patch.mindMapParentId ?? null } }
    : { kind: 'update', objectId, patch: { mindMapBranchLabel: label },
      expectedMindMapLink: { observedRevision, parentId, label: patch.mindMapBranchLabel ?? null } };
}
