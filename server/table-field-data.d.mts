import type { TableRowLayout } from './table-row-layout.mjs';
import type { TableFormulaToken } from './table-formula.mjs';

export type FieldKind = 'text' | 'decimal' | 'date';
export type TableField = { id: string; kind: FieldKind; formula?: TableFormulaToken[] };
export type TableFormulaDefinition = { id: string; formula: TableFormulaToken[] };
export type TableFieldLayout = TableField[] | null;
export type TableFieldState = { generation: number; fields: TableFieldLayout; rowLayout?: TableRowLayout };
export type TableFieldArchive = { objectId: string; fields: TableField[]; rowLayout?: TableRowLayout }[];
export type PortableTableFieldArchive = {
  tableFields?: TableFieldArchive;
  tableFormulas?: { objectId: string; formulaFields: TableFormulaDefinition[] }[];
  tableRowLayouts?: { objectId: string; rowLayout: TableRowLayout }[];
};

export const tableFieldKinds: readonly ['text', 'decimal', 'date'];

export function normalizeTableFieldLayout(value: unknown): TableFieldLayout;
export function tableFieldLayoutWithoutFormulas(fields: TableFieldLayout): TableFieldLayout;
export function tableFormulaDefinitions(fields: TableFieldLayout): TableFormulaDefinition[];
export function withTableFormulaDefinitions(fields: TableFieldLayout, definitions: unknown): TableFieldLayout;
export function normalizeTableFieldState(value: unknown): TableFieldState;
export function normalizeTableFieldArchive(value: unknown,
  objects: readonly { id: string; type: string; text?: string }[], formulas?: unknown, rows?: unknown): TableFieldArchive | undefined;
export function portableTableFields(layouts: TableFieldArchive): PortableTableFieldArchive;
export function sameTableFieldLayout(left: TableFieldLayout, right: TableFieldLayout): boolean;
export function sameTableFieldState(left: TableFieldState | null | undefined, right: TableFieldState | null | undefined): boolean;
export function isCalendarDate(value: string): boolean;
export function validateTableFieldCells(text: string | null | undefined, fields: TableFieldLayout): void;
