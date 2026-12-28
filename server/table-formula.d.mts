import type { TableField, TableFieldLayout } from './table-field-data.mjs';

export type TableFormulaToken = '+' | '-' | '*' | '/' | '(' | ')' | { constant: string } | { fieldId: string };
export function normalizeTableFormulas(fields: TableField[]): TableField[];
export function parseTableFormula(text: string, fields: TableField[], columnIndex: number): TableFormulaToken[];
export function formatTableFormula(formula: TableFormulaToken[] | undefined, fields: TableField[]): string;
export function applyTableFormulas(rows: string[][], fields: TableFieldLayout): string[][];
export function brokenFormula(fields: TableFieldLayout): number | undefined;
