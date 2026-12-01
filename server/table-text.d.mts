export type TableRows = string[][];

export const tableTextLimit: 8192;
export const tableRowLimit: 24;
export const tableColumnLimit: 10;
export const tableCellLimit: 1024;

export function parseTableText(text?: string): TableRows;
export function serializeTableText(rows: TableRows): string;
