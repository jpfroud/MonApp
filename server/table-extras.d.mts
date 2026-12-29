interface Point { x: number; y: number }
export interface TableExtraColumn { k?: string; o?: [string, string?][] }
export interface TableExtraView { i: string; t: 't' | 'l'; n?: string; g?: number; s?: [number, 1 | -1]; f?: [number, string, string?][]; h?: number[] }
export type TableExtraWords = [row: number, column: number, hash: string, runs: (number | string)[][]];
export interface TableExtras { c?: (TableExtraColumn | null)[]; v?: TableExtraView[]; w?: TableExtraWords[] }
export const tableExtrasLimit: number;
export function isTableExtra(point: Point): boolean;
export function readTableExtras(points: readonly Point[] | undefined): { extras?: Required<TableExtras>; newer?: Point[] };
export function writeTableExtras(extras: TableExtras): Point[];
export function reorderTableExtras(extras: TableExtras, columns: readonly (number | null)[]): TableExtras;
export function tableExtrasMark(points: readonly Point[] | undefined, all?: boolean): string;
export function textHash(text: string): string;
export function placeWords<Entry extends readonly [row: number, column: number, hash: string, ...rest: unknown[]]>(words: readonly Entry[], rows: readonly (readonly string[])[]): Entry[];
/** Le contenu neuf d’un tableau, et ses mots mis en forme qui le suivent. */
export function followedTable(table: { text?: string; points?: Point[] }, text: string): { text: string; points?: Point[] };
export function hasOwnWords(table: { text?: string; points?: readonly Point[] }, row: number, column: number): boolean;
