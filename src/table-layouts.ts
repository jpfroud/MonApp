import type { NativeTable } from '../server/board-native-tables.mjs';
import type { BoardCellTextFormat } from '../server/board-rich-text.mjs';
import type { TableFieldState } from '../server/table-field-data.mjs';
import type { BoardObject, BoardOperation } from './model';

/** Types des colonnes et identifiants des lignes d’un tableau, que son texte ne dit pas. */
export type TableLayout = Omit<NativeTable, 'format'>;
export type TableLayouts = ReadonlyMap<string, TableLayout>;

/**
 * Suit une opération confirmée. Rend la même carte quand aucun tableau n’est concerné. Un tableau supprimé garde ses colonnes :
 * rétabli, il se copie sans attendre que le serveur les renvoie.
 */
export function tableLayoutsAfter(layouts: TableLayouts, operation: BoardOperation, state?: TableFieldState): TableLayouts {
  if (operation.kind === 'delete' || operation.kind === 'update' && !state) return layouts;
  const objectId = operation.kind === 'create' ? operation.object.id : operation.objectId;
  const fields = state?.fields;
  if (!fields && !layouts.has(objectId)) return layouts;
  const next = new Map(layouts);
  if (fields) next.set(objectId, { objectId, fields, ...(state?.rowLayout && { rowLayout: state.rowLayout }) });
  else next.delete(objectId);
  return next;
}

/** Ce que les tableaux d’une sélection emportent en plus de leur texte ; rien si aucun n’a de colonne typée. */
export function selectionTables(objects: readonly BoardObject[], layouts: TableLayouts,
  formats: ReadonlyMap<string, BoardCellTextFormat>): NativeTable[] | undefined {
  const tables = objects.flatMap(({ id }) => {
    const layout = layouts.get(id);
    const format = formats.get(id);
    return layout ? [format ? { ...layout, format } : layout] : [];
  });
  return tables.length ? tables : undefined;
}
