import { tableColumnLimit, tableRowLimit } from '../server/table-text.mjs';
import type { BoardObject, Point } from './model';
import type { TableAxis, TableContentChange } from './table-structure';
import { layoutTable, type TableRange, type TableStyle } from './table-style.ts';

// Lignes et colonnes figées ou masquées, rangées dans `points` avec les tailles (voir table-style.ts), à des adresses qu’une version plus ancienne ignore.
// Figé : x = 9201 × 256 + 1 pour les lignes, 9202 × 256 + 1 pour les colonnes, y = nombre de rangs figés depuis le début.
// Masqué : x = (9300 + colonne) × 256 + 1 ou (9400 + ligne) × 256 + 1, y = 1. Un rang masqué garde son contenu et sa taille.

export interface TableViewStyle {
  /** Nombre de rangs figés depuis le début ; absent quand rien n’est figé. */
  frozen?: { rows: number; columns: number };
  /** Rangs masqués, dans l’ordre ; absent quand tout est affiché. */
  hidden?: { rows: readonly number[]; columns: readonly number[] };
}

const frozenRowsAddress = 9201, frozenColumnsAddress = 9202, hiddenColumnAddress = 9300, hiddenRowAddress = 9400;

export function readTableView(points: readonly Point[]): TableViewStyle {
  let rows = 0, columns = 0;
  const hiddenRows = new Set<number>(), hiddenColumns = new Set<number>();
  for (const { x, y } of points) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || y < 1 || x % 256 !== 1) continue;
    const address = (x - 1) / 256;
    if (address === frozenRowsAddress) rows = Math.min(y, tableRowLimit);
    else if (address === frozenColumnsAddress) columns = Math.min(y, tableColumnLimit);
    else if (address >= hiddenColumnAddress && address < hiddenColumnAddress + tableColumnLimit) hiddenColumns.add(address - hiddenColumnAddress);
    else if (address >= hiddenRowAddress && address < hiddenRowAddress + tableRowLimit) hiddenRows.add(address - hiddenRowAddress);
  }
  return tableView({ rows, columns }, { rows: [...hiddenRows], columns: [...hiddenColumns] });
}

export function writeTableView({ frozen, hidden }: TableViewStyle): Point[] {
  const at = (address: number, y: number) => ({ x: address * 256 + 1, y });
  return [
    ...(frozen?.rows ? [at(frozenRowsAddress, frozen.rows)] : []), ...(frozen?.columns ? [at(frozenColumnsAddress, frozen.columns)] : []),
    ...(hidden?.columns ?? []).map(column => at(hiddenColumnAddress + column, 1)), ...(hidden?.rows ?? []).map(row => at(hiddenRowAddress + row, 1)),
  ];
}

/** Les deux réglages, chacun absent quand il ne dit rien. */
function tableView(frozen: NonNullable<TableViewStyle['frozen']>, hidden: NonNullable<TableViewStyle['hidden']>): TableViewStyle {
  const sorted = (ranks: readonly number[]) => [...ranks].sort((first, second) => first - second);
  return { ...((frozen.rows || frozen.columns) && { frozen }),
    ...((hidden.rows.length || hidden.columns.length) && { hidden: { rows: sorted(hidden.rows), columns: sorted(hidden.columns) } }) };
}

/** Un rang masqué le reste où qu’il aille ; un rang ajouté parmi les rangs figés l’est aussi. */
export function reorderTableView({ frozen, hidden }: TableViewStyle, order: { rows: readonly (number | null)[]; columns: readonly (number | null)[] }): TableViewStyle {
  const follow = (ranks: readonly number[] = [], axis: readonly (number | null)[]) => axis.flatMap((from, index) => from !== null && ranks.includes(from) ? [index] : []);
  const count = (before = 0, axis: readonly (number | null)[]) => {
    if (!before) return 0;
    let next = axis.filter(from => from !== null && from < before).length;
    axis.forEach((from, index) => { if (from === null && index < next) next++; });
    return next;
  };
  return tableView({ rows: count(frozen?.rows, order.rows), columns: count(frozen?.columns, order.columns) },
    { rows: follow(hidden?.rows, order.rows), columns: follow(hidden?.columns, order.columns) });
}

/** Rangs réellement masqués d’un axe : un tableau montre toujours au moins un rang. */
export function hiddenRanks(ranks: readonly number[] | undefined, length: number): ReadonlySet<number> {
  const inside = (ranks ?? []).filter(rank => rank < length);
  return new Set(inside.length < length ? inside : []);
}

/** Rangs figés d’un axe : une fusion à cheval est figée tout entière. */
export function frozenRanks(count: number | undefined, length: number, spans: readonly { start: number; size: number }[]) {
  let end = Math.min(count ?? 0, length);
  for (let grown = end > 0; grown;) {
    grown = false;
    for (const { start, size } of spans) if (start < end && end < start + size) { end = start + size; grown = true; }
  }
  return end;
}

const contentOf = (table: BoardObject) => layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
const plain = ({ frozen: _, hidden: __, ...style }: TableStyle): TableStyle => style;

/** Fige autant de rangs depuis le début ; un axe absent garde les siens. */
export function freezeTable(table: BoardObject, { rows, columns }: { rows?: number; columns?: number }): TableContentChange {
  const { style } = contentOf(table);
  return { style: { ...plain(style), ...tableView({ rows: rows ?? style.frozen?.rows ?? 0, columns: columns ?? style.frozen?.columns ?? 0 },
    style.hidden ?? { rows: [], columns: [] }) } };
}

function withHidden(table: BoardObject, axis: TableAxis, change: (ranks: ReadonlySet<number>) => Iterable<number>): TableContentChange {
  const { style, hidden } = contentOf(table);
  const next = { rows: [...hidden.rows], columns: [...hidden.columns], [axis === 'row' ? 'rows' : 'columns']: [...change(axis === 'row' ? hidden.rows : hidden.columns)] };
  return { style: { ...plain(style), ...tableView(style.frozen ?? { rows: 0, columns: 0 }, next) } };
}

export const hideTableLines = (table: BoardObject, axis: TableAxis, index: number, count = 1) =>
  withHidden(table, axis, ranks => new Set([...ranks, ...Array.from({ length: count }, (_, offset) => index + offset)]));

/** Affiche ces rangs, ou tous ceux de l’axe. */
export const showTableLines = (table: BoardObject, axis: TableAxis, shown?: readonly number[]) =>
  withHidden(table, axis, ranks => shown ? [...ranks].filter(rank => !shown.includes(rank)) : []);

/** Suites de rangs masqués, pour les rendre d’un clic là où ils manquent. */
export function hiddenRuns(ranks: ReadonlySet<number>): number[][] {
  const runs: number[][] = [];
  for (const rank of [...ranks].sort((first, second) => first - second)) {
    const last = runs[runs.length - 1];
    if (last?.[last.length - 1] === rank - 1) last.push(rank);
    else runs.push([rank]);
  }
  return runs;
}

type Box = { x: number; y: number; width: number; height: number };
/** Décalage des rangs figés, et place qu’ils prennent, en unités du canevas ; un décalage nul reste à sa place. */
export interface StuckTable { dx: number; dy: number; width: number; height: number }

/**
 * Rangs figés à garder au bord de la vue. Rien pour un tableau tourné, ni sur un axe où ils prendraient
 * plus de la moitié de la vue : le reste du tableau ne se lirait plus.
 */
export function stuckTable(box: Box, view: Box, layout: Pick<ReturnType<typeof layoutTable>, 'frozen' | 'xs' | 'ys'>): StuckTable | undefined {
  const { frozen, xs, ys } = layout;
  const width = xs[frozen.columns] - xs[0], height = ys[frozen.rows] - ys[0];
  const shift = (from: number, size: number, start: number, total: number, room: number) =>
    size > 0 && size <= room / 2 ? Math.max(0, Math.min(start - from, total - size)) : 0;
  const dx = shift(box.x, width, view.x, box.width, view.width), dy = shift(box.y, height, view.y, box.height, view.height);
  return dx || dy ? { dx, dy, width, height } : undefined;
}

/** Point du tableau posé sous ce point de la vue, en tenant compte des rangs figés qui le recouvrent. */
export function underStuck(box: Box, stuck: StuckTable | undefined, point: { x: number; y: number }) {
  if (!stuck) return point;
  const { dx, dy, width, height } = stuck;
  const inColumns = dx > 0 && point.x >= box.x + dx && point.x < box.x + dx + width, inRows = dy > 0 && point.y >= box.y + dy && point.y < box.y + dy + height;
  return { x: point.x - (inColumns ? dx : 0), y: point.y - (inRows ? dy : 0) };
}

/** Une plage suit les rangs figés d’un axe, passe dessous, ou les chevauche. */
export const besideFrozen = (start: number, size: number, frozen: number) => start + size <= frozen ? 'stuck' : start >= frozen ? 'under' : 'across';
export const frozenPlace = ({ row, column, rows, columns }: TableRange, frozen: { rows: number; columns: number }) =>
  ({ 'data-rows': besideFrozen(row, rows, frozen.rows), 'data-columns': besideFrozen(column, columns, frozen.columns) });
