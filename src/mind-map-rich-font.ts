import type { BoardLabelTextFormat, BoardRichTextFamily } from '../server/board-rich-text.mjs';
import { mindMapRichFontBatchType, withMindMapFamily } from '../server/mind-map-rich-font.mjs';
import type { BoardOperation } from './model';
import type { MindMapNode } from './mind-map';

type FontItem = {
  objectId: string; text: string | null; before: BoardLabelTextFormat | null; after: BoardLabelTextFormat | null;
  x: number; y: number; w: number; h: number; parentId: string | null; mindMapParentId: string | null; groupId: string | null;
};

export type MindMapRichFont = { draftScope: string; guard: { observedRevision: number; items: FontItem[] } };

export function effectiveMindMapFamilies(format: BoardLabelTextFormat | null): Set<BoardRichTextFamily> {
  const label = format?.label;
  const base = label?.defaults?.family ?? 'sans';
  const families = new Set<BoardRichTextFamily>();
  let cursor = 0;
  for (const run of label?.runs ?? []) {
    if (run.start > cursor) families.add(base);
    families.add(run.family ?? base);
    cursor = run.end;
  }
  if (!families.size || cursor < (label?.basis.length ?? 0)) families.add(base);
  return families;
}

export function mindMapRichFontIntent(nodes: MindMapNode[], formats: ReadonlyMap<string, BoardLabelTextFormat>,
  draftScope: string, observedRevision: number, family: BoardRichTextFamily): MindMapRichFont {
  const items = nodes.map(node => {
    const text = node.text ?? null;
    const before = formats.get(node.id) ?? null;
    return { objectId: node.id, text, before, after: withMindMapFamily(text, before, family),
      x: node.x, y: node.y, w: node.w, h: node.h, parentId: node.frameParentId ?? null,
      mindMapParentId: node.mindMapParentId, groupId: node.groupId ?? null };
  });
  return { draftScope, guard: { observedRevision, items } };
}

export function reverseMindMapRichFont(font: MindMapRichFont): MindMapRichFont {
  return { ...font, guard: { ...font.guard, items: font.guard.items.map(item => ({ ...item, before: item.after, after: item.before })) } };
}

export function mindMapRichFontOperations(font: MindMapRichFont): BoardOperation[] {
  return font.guard.items.map(({ objectId }) => ({ id: crypto.randomUUID(), kind: 'update', objectId, patch: {} }));
}

export function mindMapRichFontMessage(id: string, operations: BoardOperation[], font: MindMapRichFont) {
  return JSON.stringify({ type: mindMapRichFontBatchType, id, draftScope: font.draftScope, operations, mindMapRichFont: font.guard });
}

export function mindMapRichFontFits(id: string, operations: BoardOperation[], font: MindMapRichFont, limit: number) {
  const largest = { ...font, guard: { ...font.guard, observedRevision: Number.MAX_SAFE_INTEGER } };
  return new TextEncoder().encode(mindMapRichFontMessage(id, operations, largest)).byteLength <= limit;
}
