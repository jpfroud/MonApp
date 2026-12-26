import { isLargeTableText, parseTableText } from './table-text.mjs';
import { RequestError } from './validation.mjs';

// Figeage et masquage, rangés dans `points` : voir src/table-view.ts.
const frozen = address => address === 9201 || address === 9202;
const view = address => frozen(address) || address >= 9300 && address < 9500;
// Tableau dynamique : voir src/dynamic-table/dynamic-table-style.ts. Le nom et les vues restent quand les colonnes ont bougé, pas leurs types.
const dynamic = address => address >= 9500 && address < 9700;
const named = address => address === 9500 || address >= 9600 && address < 9700;
const addressOf = ({ x }) => (x - 1) / 256;
const shape = text => { const rows = parseTableText(text); return `${rows.length}:${rows[0].length}`; };

/**
 * Une page ouverte avant l’arrivée du figeage et du masquage récrit `points` sans eux : le serveur les lui rend. Quand elle ajoute ou retire
 * des lignes, les rangs masqués ne désignent plus les mêmes lignes : seul le figeage reste.
 */
export function keepTableView(operation, readObject) {
  if (operation.kind !== 'update' || !Array.isArray(operation.patch.points) || operation.patch.points.some(point => view(addressOf(point)))) return operation;
  const table = readObject(operation.objectId);
  if (table?.type !== 'table') return operation;
  const same = operation.patch.text === undefined || shape(operation.patch.text) === shape(table.text);
  const kept = (table.points ?? []).filter(point => same ? view(addressOf(point)) : frozen(addressOf(point)));
  return kept.length ? { ...operation, patch: { ...operation.patch, points: [...operation.patch.points, ...kept] } } : operation;
}

/** Une page plus ancienne lit un grand tableau de travers : ce qu’elle récrirait en effacerait une partie. Le déplacer reste permis. */
export function refuseLargeTable(operation, readObject) {
  if (operation.kind !== 'update' || operation.patch.text === undefined && operation.patch.points === undefined) return operation;
  const table = readObject(operation.objectId);
  if (table?.type === 'table' && isLargeTableText(table.text)) throw new RequestError(409, 'page_outdated', 'Rechargez la page pour modifier ce grand tableau.');
  return operation;
}

/** De même pour une page qui ne connaît pas les tableaux dynamiques. */
export function keepDynamicTable(operation, readObject) {
  if (operation.kind !== 'update' || !Array.isArray(operation.patch.points) || operation.patch.points.some(point => dynamic(addressOf(point)))) return operation;
  const table = readObject(operation.objectId);
  if (table?.type !== 'table' || !(table.points ?? []).some(point => addressOf(point) === 9500)) return operation;
  const columns = text => parseTableText(text)[0].length;
  const same = operation.patch.text === undefined || columns(operation.patch.text) === columns(table.text);
  const kept = table.points.filter(point => (same ? dynamic : named)(addressOf(point)));
  return { ...operation, patch: { ...operation.patch, points: [...operation.patch.points, ...kept] } };
}
