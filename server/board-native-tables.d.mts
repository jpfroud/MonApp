import type { BoardCellTextFormat } from './board-rich-text.mjs';
import type { TableField } from './table-field-data.mjs';
import type { TableRowLayout } from './table-row-layout.mjs';

export type NativeTable = { objectId: string; fields: TableField[]; rowLayout?: TableRowLayout; format?: BoardCellTextFormat };

export function normalizeNativeTables(input: unknown, objects: readonly {
  id: string;
  type: string;
  text?: string;
}[]): NativeTable[];
