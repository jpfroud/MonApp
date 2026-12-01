export type TableRowLayout = { ids: string[]; edges: [prerequisite: string, blocked: string][]; legacyColumnIds?: string[] };

export function normalizeTableRowLayout(value: unknown, text?: string): TableRowLayout;
export function projectTableRows(layout: TableRowLayout | undefined, previousIndices: (number | null)[]): TableRowLayout | undefined;
export function sameTableRowLayout(left?: TableRowLayout | null, right?: TableRowLayout | null): boolean;
