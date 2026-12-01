import { decodeBoardDocument, encodeBoardDocument, type BoardDocument, type BoardDocumentBlock } from '../server/board-document.mjs';

function sameBlockStructure(base: BoardDocumentBlock, candidate: BoardDocumentBlock): boolean {
  return base.id === candidate.id && base.kind === candidate.kind
    && (base.kind !== 'checklist' || candidate.kind === 'checklist' && base.checked === candidate.checked);
}

function mergeText(base: string, local: string, confirmed: string): string | null {
  if (local === base) return confirmed;
  if (confirmed === base || local === confirmed) return local;
  return null;
}

export function mergeBoardDocumentEdits(
  baseText: string, localText: string, confirmedText: string,
): { document: BoardDocument; focus: string | null } | null {
  const base = decodeBoardDocument(baseText);
  const local = decodeBoardDocument(localText);
  const confirmed = decodeBoardDocument(confirmedText);
  if (!base || !local || !confirmed || local.blocks.length !== base.blocks.length || confirmed.blocks.length !== base.blocks.length) {
    return null;
  }

  const title = mergeText(base.title, local.title, confirmed.title);
  if (title === null) return null;
  const document: BoardDocument = { title, blocks: [] };
  let focus: string | null = title !== confirmed.title ? 'title' : null;
  for (const [index, original] of base.blocks.entries()) {
    const edited = local.blocks[index];
    const current = confirmed.blocks[index];
    if (!sameBlockStructure(original, edited) || !sameBlockStructure(original, current)) return null;
    const text = mergeText(original.text, edited.text, current.text);
    if (text === null) return null;
    document.blocks.push({ ...current, text });
    if (focus === null && text !== current.text) focus = 'text-' + current.id;
  }

  try { encodeBoardDocument(document); }
  catch { return null; }
  return { document, focus };
}
