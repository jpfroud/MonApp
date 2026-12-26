export type TableRows = string[][];

export const ordinaryTable: Readonly<{ rows: 24; columns: 10; text: 8192 }>;
export const tableTextLimit: 64000;
export const tableRowLimit: 100;
export const tableColumnLimit: 26;
export const tableCellLimit: 1024;

export function parseTableText(text?: string): TableRows;
export function isLargeTableText(text: unknown): boolean;
export function serializeTableText(rows: TableRows, like?: string): string;
