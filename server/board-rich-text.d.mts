export type BoardRichTextFamily = 'sans' | 'serif' | 'mono';
export type BoardRichTextDefaults = { family?: BoardRichTextFamily; underline?: boolean; strikethrough?: boolean };
export type BoardRichTextRun = BoardRichTextDefaults & {
  start: number; end: number; bold?: boolean; italic?: boolean; color?: string; link?: string; highlight?: string;
};
export type BoardRichTextListLine = { start: number; kind: 'bullet' | 'ordered'; depth: 1 | 2 | 3; continuation?: true };
export type BoardRichTextLabel = { basis: string; defaults?: BoardRichTextDefaults; runs?: BoardRichTextRun[]; list?: BoardRichTextListLine[] };
export type BoardRichTextCell = { rowId: string; columnId: string; format: BoardRichTextLabel };
export type BoardLabelTextFormat = { version: 1; label: BoardRichTextLabel };
export type BoardCellTextFormat = { version: 1; cells: BoardRichTextCell[] };
export type BoardTextFormat = BoardLabelTextFormat | BoardCellTextFormat;
export type BoardTextFormatSource = { kind: 'label'; text: string } | { kind: 'cells'; cells: ReadonlyMap<string, ReadonlyMap<string, string>> };

export const boardRichTextLimits: Readonly<{
  text: 8192; encodedBytes: 32768; runs: 128; links: 32; linkLength: 2048; list: 64; listDepth: 3; cells: 128;
}>;
export const boardRichTextFamilies: readonly ['sans', 'serif', 'mono'];
export const editableRichTextLabelTypes: readonly ['sticky', 'text'];
export const richTextShapeLabelTypes: readonly ['rect', 'ellipse'];
export function isEditableRichTextLabelType(type: string, shapeLabels?: boolean): boolean;
export function hasRichTextLinks(format: BoardLabelTextFormat | null): boolean;
export function hasRichTextHighlights(format: BoardLabelTextFormat | null | undefined): boolean;
export function richTextHighlights(format: BoardLabelTextFormat | null | undefined): { start: number; end: number; highlight: string }[];
export function withRichTextHighlights(format: BoardLabelTextFormat | null, marks: { start: number; end: number; highlight: string }[], text: string | null): BoardLabelTextFormat | null;
export function carryHighlights(current: BoardLabelTextFormat | null, next: BoardLabelTextFormat | null, text: string | null): BoardLabelTextFormat | null;
export function readBoardRichTextLinks(text: string, format: BoardLabelTextFormat | null | undefined): { start: number; end: number; href: string; label: string }[];
export function normalizeEditableLabelFormat(input: unknown, text: string | null, options?: { lists?: boolean; links?: boolean; highlights?: boolean }): BoardLabelTextFormat | null;
export function projectEditableLabelFormat(format: BoardLabelTextFormat | null, options?: { lists?: boolean; links?: boolean; highlights?: boolean }): BoardLabelTextFormat | null;
export function normalizeBoardTextFormat(input: unknown, source: Extract<BoardTextFormatSource, { kind: 'label' }>): BoardLabelTextFormat | null;
export function normalizeBoardTextFormat(input: unknown, source: Extract<BoardTextFormatSource, { kind: 'cells' }>): BoardCellTextFormat | null;
export function normalizeBoardTextFormat(input: unknown, source: BoardTextFormatSource): BoardTextFormat | null;
