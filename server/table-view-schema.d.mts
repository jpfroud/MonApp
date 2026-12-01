import type { FieldKind } from './table-field-data.mjs';
import type { SavedTableView, TableViewPresentation } from '../src/table-saved-view';

export const tableViewNameLimit: number;
export function tableViewName(input: string): string | null;
export function validSavedTableView(value: unknown): value is SavedTableView;
export function validTableViewPresentation(presentation: unknown): boolean;
export function normalizeTypedTablePresentation(value: unknown): TableViewPresentation<string> | null;
export function tableViewPresentationFits<T extends string | number>(
  presentation: import('../src/table-saved-view').TableViewSettings<T>['presentation'],
  kindOf: (column: T) => FieldKind | undefined,
): boolean;
