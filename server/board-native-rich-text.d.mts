import type { BoardCellTextFormat, BoardLabelTextFormat } from './board-rich-text.mjs';
import type { TableFieldArchive } from './table-field-data.mjs';

export function nativeRichTextImportScene(input: Record<string, unknown>): Record<string, unknown> | undefined;
export function normalizeNativeRichTextFormats(input: unknown, objects: readonly {
  id: string;
  type: string;
  text?: string;
}[], options?: { shapeLabels?: boolean }): { objectId: string; format: BoardLabelTextFormat }[];
export function normalizeNativeTableTextFormats(input: unknown, objects: readonly {
  id: string;
  type: string;
  text?: string;
}[], tableFields?: Readonly<TableFieldArchive>): { objectId: string; format: BoardCellTextFormat }[];
export function normalizeNativeTextBackgrounds(input: unknown, objects: readonly { id: string; type: string }[]): { objectId: string; color: string }[];
