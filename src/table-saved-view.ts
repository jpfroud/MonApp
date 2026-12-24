import type { FieldKind, TableFieldLayout } from '../server/table-field-data.mjs';
import { tableViewName, tableViewPresentationFits, validTableViewPresentation } from '../server/table-view-schema.mjs';
import type { TableFilterOperator } from './table';
import type { TimelineScale } from './timeline.ts';
import { locale } from './i18n/text.ts';

type ColumnReference = string | number;
export type TableViewPresentation<T extends ColumnReference> =
  | { mode: 'kanban'; group: T; title: T }
  | { mode: 'timeline'; title: T; start: T; end: T | null; scale: TimelineScale; anchor: string };
export type TableViewSettings<T extends ColumnReference> = {
  query: string;
  filterColumn: T | null;
  sortColumn: T | null;
  sortDirection: 'asc' | 'desc';
  groupColumn: T | null;
  filterMode: 'all' | 'any';
  rules: { column: T; kind: FieldKind; operator: TableFilterOperator; value: string }[];
  order: T[];
  hidden: T[];
  presentation?: TableViewPresentation<T>;
};
export type TableViewGrid = {
  columnIds: readonly number[];
  headers: readonly string[];
  fields: TableFieldLayout;
  legacyColumnIds?: readonly string[];
  source: string | null;
};
export type SavedTableView = {
  version: 1;
  name: string;
  basis: string;
  settings: TableViewSettings<ColumnReference>;
};

export { tableViewName, tableViewNameLimit, validSavedTableView } from '../server/table-view-schema.mjs';
export const tableViewLimit = 8;
const encoder = new TextEncoder();

async function columnBasis({ fields, headers, source }: TableViewGrid) {
  if (fields) return 'fields';
  const distinctHeaders = headers.map(header => header.normalize('NFKC').trim().toLocaleLowerCase(locale));
  const hasDistinctHeaders = distinctHeaders.every(Boolean) && new Set(distinctHeaders).size === headers.length;
  const projection = hasDistinctHeaders ? ['headers', headers] : ['source', source];
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(projection))));
  return Array.from(hash, value => value.toString(16).padStart(2, '0')).join('');
}

export type SyncedTablePresentation = {
  copyGeneration: number;
  sourceGeneration: number;
  tag: string | null;
  presentation: TableViewPresentation<string> | null;
  writable: boolean;
};

export function remapTablePresentation<From extends ColumnReference, To extends ColumnReference>(
  presentation: TableViewPresentation<From>, mapping: ReadonlyMap<From, To>,
): TableViewPresentation<To> | null {
  const title = mapping.get(presentation.title);
  if (title === undefined) return null;
  if (presentation.mode === 'kanban') {
    const group = mapping.get(presentation.group);
    return group === undefined ? null : { mode: 'kanban', title, group };
  }
  const start = mapping.get(presentation.start);
  const end = presentation.end === null ? null : mapping.get(presentation.end);
  return start === undefined || end === undefined ? null : { ...presentation, title, start, end };
}

function remapSettings<From extends ColumnReference, To extends ColumnReference>(
  current: TableViewSettings<From>, mapping: ReadonlyMap<From, To>,
): TableViewSettings<To> | null {
  const { filterColumn, sortColumn, groupColumn, order, hidden, rules, presentation } = current;
  const referenced = [filterColumn, sortColumn, groupColumn, ...order, ...hidden, ...rules.map(rule => rule.column)];
  if (referenced.some(column => column !== null && !mapping.has(column))) return null;
  const resolve = (column: From | null) => column === null ? null : mapping.get(column)!;
  const mappedPresentation = presentation && remapTablePresentation(presentation, mapping);
  if (presentation && !mappedPresentation) return null;
  return {
    query: current.query, filterColumn: resolve(filterColumn), sortColumn: resolve(sortColumn),
    sortDirection: current.sortDirection, groupColumn: resolve(groupColumn), filterMode: current.filterMode,
    rules: rules.map(rule => ({ ...rule, column: mapping.get(rule.column)! })),
    order: order.map(column => mapping.get(column)!), hidden: hidden.map(column => mapping.get(column)!),
    ...(mappedPresentation && { presentation: mappedPresentation }),
  };
}

export async function captureTableView(name: string, grid: TableViewGrid, settings: TableViewSettings<number>): Promise<SavedTableView | null> {
  const label = tableViewName(name);
  const mapped = remapSettings(settings, new Map<number, ColumnReference>(grid.columnIds.map((id, index) => [id, grid.fields?.[index]?.id ?? index])));
  if (!label || !mapped || !tableViewPresentationFits(settings.presentation, id => grid.fields?.[grid.columnIds.indexOf(id)]?.kind ?? 'text') || !validTableViewPresentation(mapped.presentation)) return null;
  return { version: 1, name: label, basis: await columnBasis(grid), settings: mapped };
}

export async function projectTableView(saved: SavedTableView, grid: TableViewGrid): Promise<TableViewSettings<number> | null> {
  const usesPositions = saved.basis !== 'fields';
  const { fields, legacyColumnIds } = grid;
  if (usesPositions && fields && (!legacyColumnIds || legacyColumnIds.length !== fields.length
    || fields.some((field, index) => field.id !== legacyColumnIds[index] || field.kind !== 'text'))) return null;
  if (saved.basis !== await columnBasis(usesPositions ? { ...grid, fields: null } : grid)) return null;
  const mapping = new Map<ColumnReference, number>(grid.columnIds.map((id, index) => [usesPositions ? index : grid.fields?.[index]?.id ?? index, id]));
  const projected = remapSettings(saved.settings, mapping);
  if (!projected || projected.hidden.length >= grid.columnIds.length || !tableViewPresentationFits(projected.presentation, id => grid.fields?.[grid.columnIds.indexOf(id)]?.kind ?? 'text')) return null;
  for (const rule of projected.rules) {
    if (rule.kind !== (grid.fields?.[grid.columnIds.indexOf(rule.column)]?.kind ?? 'text')) return null;
  }
  return projected;
}
