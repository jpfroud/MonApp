import type { BoardCellTextFormat, BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import type { TableLayouts } from '../table-layouts';

/** Mots mis en forme d’un tableau, rangés par `ligne:colonne`. */
export type TableWords = ReadonlyMap<string, BoardLabelTextFormat>;
const none: ReadonlyMap<string, TableWords> = new Map();
let shown = none;

/** Le serveur désigne ces cellules par leurs identifiants ; la peinture, les exports et les liens par leur place. */
export function placeTableWords(formats: ReadonlyMap<string, BoardCellTextFormat> | undefined, layouts: TableLayouts | undefined): ReadonlyMap<string, TableWords> {
  if (!formats?.size || !layouts) return none;
  return new Map([...formats].flatMap(([id, { cells }]) => {
    const layout = layouts.get(id);
    if (!layout?.rowLayout) return [];
    const rows = new Map(layout.rowLayout.ids.map((row, index) => [row, index + 1])), columns = new Map(layout.fields.map((field, index) => [field.id, index]));
    return [[id, new Map(cells.flatMap(({ rowId, columnId, format }) => {
      const row = rows.get(rowId), column = columns.get(columnId);
      return row === undefined || column === undefined ? [] : [[`${row}:${column}`, { version: 1 as const, label: format }] as const];
    }))] as const];
  }));
}

/** Un seul tableau blanc est ouvert à la fois. Un format dont le texte a changé depuis ne s’applique pas : la peinture compare les deux. */
export const showTableWords = (words: ReadonlyMap<string, TableWords>) => { shown = words; };
export const tableWordsOf = (id: string): TableWords | undefined => shown.get(id);
