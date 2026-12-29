import type { BoardLabelTextFormat, BoardRichTextFamily } from '../server/board-rich-text.mjs';
import { mindMapRichFontBatchType, stickyRichFontBatchType, objectRichFontBatchType, withMindMapFamily } from '../server/mind-map-rich-font.mjs';
import { normalizeEditableLabelFormat } from '../server/board-rich-text.mjs';
import type { BoardObject, BoardOperation } from './model';
import { canvasInk, ownInk } from './canvas-object-style';
import { normalizeBoardRichTextLines } from './board-rich-text-layout';
import { selectedValue } from './board-rich-text-marks';
import { applyBoardRichTextSelectionStyle, type BoardRichTextSelectionPatch } from './board-rich-text-selection';
import { t } from './i18n/text.ts';

type FontItem = {
  objectId: string; text: string | null; before: BoardLabelTextFormat | null; after: BoardLabelTextFormat | null;
  x: number; y: number; w: number; h: number; parentId: string | null; mindMapParentId?: string | null; groupId: string | null;
  labelType?: BoardObject['type']; shape?: BoardObject['shape'] | null; rotation?: number | null; rotationActive?: boolean | null;
};

/** `marks` : tout le style du texte peut changer, pas la seule police. */
export type SelectionRichFont = { target: 'mindMap' | 'sticky' | 'objects'; draftScope: string; guard: { observedRevision: number; items: FontItem[]; marks?: true } };

type LabelMarks = Pick<BoardRichTextSelectionPatch, 'family' | 'bold' | 'italic' | 'underline' | 'strikethrough' | 'color'>;

/** Style du texte entier d’un objet : les passages qui portaient ce réglage le perdent. `null` rend celui de l’objet. */
export function withLabelMarks(object: BoardObject, before: BoardLabelTextFormat | null, marks: LabelMarks): BoardLabelTextFormat | null {
  const text = normalizeBoardRichTextLines(object.text ?? '');
  const label = before?.label;
  const defaults: Record<string, unknown> = { ...label?.defaults };
  const chosen = Object.keys(marks) as (keyof LabelMarks)[];
  const runs = (label?.runs ?? []).map(run => ({ ...run }));
  for (const run of runs) for (const mark of chosen) delete run[mark];
  const own = { bold: object.fontWeight === 'bold', italic: object.fontStyle === 'italic', color: ownInk(object)?.toLowerCase() };
  const written: BoardRichTextSelectionPatch = {};
  for (const mark of chosen) {
    const value = marks[mark] ?? undefined;
    if (mark === 'family' || mark === 'underline' || mark === 'strikethrough') {
      if (value) defaults[mark] = value;
      else delete defaults[mark];
    } else if (value !== undefined && value !== own[mark]) Object.assign(written, { [mark]: value });
    // L’encre automatique ne se distingue que sur un objet qui porte la sienne.
    else if (mark === 'color' && value === undefined && own.color) written.color = canvasInk;
  }
  const kept = runs.filter(run => Object.keys(run).length > 2);
  const list = label?.list;
  const base = Object.keys(defaults).length || kept.length || list?.length ? { version: 1 as const, label: { basis: text,
    ...(Object.keys(defaults).length && { defaults }), ...(kept.length && { runs: kept }), ...(list?.length && { list }) } } as BoardLabelTextFormat : null;
  const format = normalizeEditableLabelFormat(base, object.text ?? null, { lists: true, links: true, highlights: true });
  if (!text || !Object.keys(written).length) return format;
  const result = applyBoardRichTextSelectionStyle(text, format, { start: 0, end: text.length }, written);
  if (!result.ok) throw new Error(t('Cette mise en forme dépasse les limites du texte.'));
  return result.format;
}

/** Réglage du texte entier d’un objet, passages compris ; « mixed » s’il change d’un mot à l’autre. */
export function wholeLabelMark(object: BoardObject, format: BoardLabelTextFormat | null, mark: 'family' | 'bold' | 'italic' | 'underline' | 'strikethrough' | 'color') {
  const length = normalizeBoardRichTextLines(object.text ?? '').length;
  return selectedValue(format, { bold: object.fontWeight === 'bold', italic: object.fontStyle === 'italic', color: ownInk(object)?.toLowerCase() }, { start: 0, end: length }, mark);
}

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
  draftScope: string, observedRevision: number, family: BoardRichTextFamily | LabelMarks): SelectionRichFont {
  const marks = typeof family === 'object' ? family : undefined;
  const items = objects.map(object => {
    const text = object.text ?? null;
    const before = formats.get(object.id) ?? null;
    return { objectId: object.id, text, before, after: typeof family === 'object' ? withLabelMarks(object, before, family) : withMindMapFamily(text, before, family),
      x: object.x, y: object.y, w: object.w, h: object.h, parentId: object.frameParentId ?? null,
      ...(target === 'mindMap' && { mindMapParentId: object.mindMapParentId }), groupId: object.groupId ?? null,
      ...(target === 'objects' && { labelType: object.type, shape: object.shape ?? null, rotation: object.rotation ?? null,
        rotationActive: object.rotationActive ?? null }) };
  });
  return { target, draftScope, guard: { observedRevision, items, ...(marks && { marks: true as const }) } };
}

export const changesRichFont = ({ guard }: SelectionRichFont) => guard.items.some(({ before, after }) => JSON.stringify(before) !== JSON.stringify(after));

export function reverseSelectionRichFont(font: SelectionRichFont): SelectionRichFont {
  return { ...font, guard: { ...font.guard, items: font.guard.items.map(item => ({ ...item, before: item.after, after: item.before })) } };
}

export function selectionRichFontOperations(font: SelectionRichFont): BoardOperation[] {
  return font.guard.items.map(({ objectId }) => ({ id: crypto.randomUUID(), kind: 'update', objectId, patch: {} }));
}

export function selectionRichFontMessage(id: string, operations: BoardOperation[], font: SelectionRichFont) {
  const { type, field } = font.target === 'objects' ? { type: objectRichFontBatchType, field: 'objectRichFont' }
    : font.target === 'sticky' ? { type: stickyRichFontBatchType, field: 'stickyRichFont' }
      : { type: mindMapRichFontBatchType, field: 'mindMapRichFont' };
  return JSON.stringify({ type, id, draftScope: font.draftScope, operations, [field]: font.guard });
}

export function selectionRichFontFits(id: string, operations: BoardOperation[], font: SelectionRichFont, limit: number) {
  const largest = { ...font, guard: { ...font.guard, observedRevision: Number.MAX_SAFE_INTEGER } };
  return new TextEncoder().encode(selectionRichFontMessage(id, operations, largest)).byteLength <= limit;
}
