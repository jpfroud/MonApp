import type { BoardLabelTextFormat, BoardRichTextFamily } from '../server/board-rich-text.mjs';
import { mindMapRichFontBatchType, stickyRichFontBatchType, withMindMapFamily } from '../server/mind-map-rich-font.mjs';
import type { BoardObject, BoardOperation } from './model';

type FontItem = {
  objectId: string; text: string | null; before: BoardLabelTextFormat | null; after: BoardLabelTextFormat | null;
  x: number; y: number; w: number; h: number; parentId: string | null; mindMapParentId?: string | null; groupId: string | null;
};

export type SelectionRichFont = { target: 'mindMap' | 'sticky'; draftScope: string; guard: { observedRevision: number; items: FontItem[] } };

export function effectiveLabelFamilies(format: BoardLabelTextFormat | null): Set<BoardRichTextFamily> {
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

export function selectionRichFontIntent(target: SelectionRichFont['target'], objects: BoardObject[], formats: ReadonlyMap<string, BoardLabelTextFormat>,
  draftScope: string, observedRevision: number, family: BoardRichTextFamily): SelectionRichFont {
  const items = objects.map(object => {
    const text = object.text ?? null;
    const before = formats.get(object.id) ?? null;
    return { objectId: object.id, text, before, after: withMindMapFamily(text, before, family),
      x: object.x, y: object.y, w: object.w, h: object.h, parentId: object.frameParentId ?? null,
      ...(target === 'mindMap' && { mindMapParentId: object.mindMapParentId }), groupId: object.groupId ?? null };
  });
  return { target, draftScope, guard: { observedRevision, items } };
}

export function reverseSelectionRichFont(font: SelectionRichFont): SelectionRichFont {
  return { ...font, guard: { ...font.guard, items: font.guard.items.map(item => ({ ...item, before: item.after, after: item.before })) } };
}

export function selectionRichFontOperations(font: SelectionRichFont): BoardOperation[] {
  return font.guard.items.map(({ objectId }) => ({ id: crypto.randomUUID(), kind: 'update', objectId, patch: {} }));
}

export function selectionRichFontMessage(id: string, operations: BoardOperation[], font: SelectionRichFont) {
  const sticky = font.target === 'sticky';
  return JSON.stringify({ type: sticky ? stickyRichFontBatchType : mindMapRichFontBatchType, id, draftScope: font.draftScope, operations,
    [sticky ? 'stickyRichFont' : 'mindMapRichFont']: font.guard });
}

export function selectionRichFontFits(id: string, operations: BoardOperation[], font: SelectionRichFont, limit: number) {
  const largest = { ...font, guard: { ...font.guard, observedRevision: Number.MAX_SAFE_INTEGER } };
  return new TextEncoder().encode(selectionRichFontMessage(id, operations, largest)).byteLength <= limit;
}
