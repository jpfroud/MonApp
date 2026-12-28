interface Point { x: number; y: number }
export interface TableExtraColumn { k?: string; o?: [string, string][] }
export interface TableExtraView { i: string; t: 't' | 'l'; n?: string; g?: number; s?: [number, 1 | -1]; f?: [number, string, string?][]; h?: number[] }
export interface TableExtras { c?: (TableExtraColumn | null)[]; v?: TableExtraView[] }
export const tableExtrasLimit: number;
export function isTableExtra(point: Point): boolean;
export function readTableExtras(points: readonly Point[] | undefined): { extras?: Required<TableExtras>; newer?: Point[] };
export function writeTableExtras(extras: TableExtras): Point[];
export function reorderTableExtras(extras: TableExtras, columns: readonly (number | null)[]): Required<TableExtras>;
export function tableExtrasMark(points: readonly Point[] | undefined): string;
