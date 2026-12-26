import type { BoardLabelTextFormat, BoardRichTextFamily } from './board-rich-text.mjs';
export const mindMapRichFontBatchType: 'op-batch-mind-map-rich-font';
export const stickyRichFontBatchType: 'op-batch-sticky-rich-font';
export const objectRichFontBatchType: 'op-batch-object-rich-font';
export function withMindMapFamily(text: string | null, format: BoardLabelTextFormat | null, family: BoardRichTextFamily | null): BoardLabelTextFormat | null;
