import { ordinaryTable, tableColumnLimit, tableRowLimit } from '../server/table-text.mjs';

/** Taille qu’un tableau peut prendre avec ce serveur ; un serveur plus ancien s’arrête aux tableaux ordinaires. */
export const tableCapacity = { rows: tableRowLimit as number, columns: tableColumnLimit as number };

export function setTableCapacity(large: boolean) {
  Object.assign(tableCapacity, large ? { rows: tableRowLimit, columns: tableColumnLimit } : { rows: ordinaryTable.rows, columns: ordinaryTable.columns });
}
