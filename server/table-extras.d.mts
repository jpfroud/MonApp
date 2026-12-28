interface Point { x: number; y: number }
export interface TableExtraColumn { k?: string; o?: [string, string][] }
export interface TableExtraView { i: string; t: 't' | 'l'; n?: string; g?: number; s?: [number, 1 | -1]; f?: [number, string, string?][]; h?: number[] }
export type TableExtraWords = [row: number, column: number, hash: string, runs: (number | string)[][]];
export interface TableExtras { c?: (TableExtraColumn | null)[]; v?: TableExtraView[]; w?: TableExtraWords[] }
export const tableExtrasLimit: number;
export function isTableExtra(point: Point): boolean;
export function readTableExtras(points: readonly Point[] | undefined): { extras?: Required<TableExtras>; newer?: Point[] };
export function writeTableExtras(extras: TableExtras): Point[];
export function reorderTableExtras(extras: TableExtras, columns: readonly (number | null)[], rows?: readonly (number | null)[]): TableExtras;
export function tableExtrasMark(points: readonly Point[] | undefined): string;
export function textHash(text: string): string;
export function wordLinks(table: { points?: readonly Point[] }, column: number, text: string): { start: number; end: number; href: string; label: string }[];
