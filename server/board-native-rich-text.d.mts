import type { BoardLabelTextFormat } from './board-rich-text.mjs';

export function nativeRichTextImportScene(input: Record<string, unknown>): Record<string, unknown> | undefined;
export function normalizeNativeRichTextFormats(input: unknown, objects: readonly {
  id: string;
  type: string;
  text?: string;
}[], options?: { shapeLabels?: boolean }): { objectId: string; format: BoardLabelTextFormat }[];
