import { parseTableText } from './table-text.mjs';

// Figeage et masquage, rangés dans `points` : voir src/table-view.ts.
const frozen = address => address === 9201 || address === 9202;
const view = address => frozen(address) || address >= 9300 && address < 9500;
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
