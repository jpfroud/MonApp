import { shownDate } from './shown-date.ts';
import { hiddenRanks } from '../table-view.ts';
import type { TableRows } from '../table.ts';
import type { TableStyle } from '../table-style.ts';
import { checkedCell, choiceOf, columnChoices, multiValues, numberOf, sortedRows } from './dynamic-table.ts';
import type { DynamicColumn, TableView, ViewFilter } from './dynamic-table-style.ts';
import { t } from '../i18n/text.ts';

const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

function passes(cell: string, { test, value }: ViewFilter, kind: DynamicColumn | undefined) {
  const text = choiceOf(cell), values = kind?.kind === 'multi' ? multiValues(cell) : [text];
  // Un filtre commencé, sans valeur, ne cache rien.
  if (test === 'empty') return !text;
  if (test === 'filled') return Boolean(text);
  if (!value.trim()) return true;
  if (test === 'is' || test === 'not') return values.some(one => plain(one) === plain(choiceOf(value))) === (test === 'is');
  if (test === 'has') return plain(text).includes(plain(value.trim()));
  const [found, limit] = kind?.kind === 'date' ? [text, value] : [numberOf(text), numberOf(value)];
  return Boolean(text) && found !== undefined && limit !== undefined && (test === 'above' ? found >= limit : found <= limit);
}

/** Rangs des lignes qu’une vue montre, dans son ordre. Les lignes masquées de « Tableau » le restent partout, l’en-tête n’y est pas. */
export function viewRows(rows: TableRows, style: TableStyle, view?: TableView): number[] {
  const masked = hiddenRanks(style.hidden?.rows, rows.length), columns = style.dynamic?.columns ?? [], { sort, filters = [] } = view ?? {};
  const order = sort && sort.column < rows[0].length ? sortedRows(rows, sort.column, sort.direction, columns[sort.column]) : rows.map((_, index) => index);
  return order.filter(index => index && !masked.has(index) && filters.every(filter => filter.column >= rows[0].length || passes(rows[index][filter.column], filter, columns[filter.column])));
}

/** Au-delà, les valeurs d’un regroupement et les cases d’un choix multiple ne se liraient plus. */
export const groupLimit = 60;

export interface RowGroup { value: string; label: string; rows: number[]; /** Valeurs au-delà de la limite, réunies : on n’y ajoute pas de ligne. */ rest?: true }

/** Lignes d’une vue rangées sous leurs titres ; un seul groupe sans titre quand elle n’en a pas. Une ligne à plusieurs choix paraît sous chacun. */
export function viewGroups(rows: TableRows, style: TableStyle, view: TableView, group: number | undefined): RowGroup[] {
  const order = viewRows(rows, style, view);
  if (group === undefined) return [{ value: '', label: '', rows: order }];
  const kind = style.dynamic?.columns[group], found = new Map<string, number[]>();
  for (const row of order) {
    const values = kind?.kind === 'multi' ? multiValues(rows[row][group]) : [choiceOf(rows[row][group])].filter(Boolean);
    for (const value of values.length ? values : ['']) found.set(value, [...found.get(value) ?? [], row]);
  }
  const named = columnChoices(rows, group, kind).filter(value => found.has(value)), shown = named.slice(0, groupLimit);
  const groups = [...shown, ''].map(value => ({ value, label: kind?.kind === 'check' && value === checkedCell ? t('Coché') : kind?.kind === 'date' && value ? shownDate(value) : value || (kind?.kind === 'check' ? t('Non coché') : t('Sans valeur')), rows: found.get(value) ?? [] }));
  // Une colonne de phrases aurait des centaines de groupes : le reste tient ensemble, et se voit.
  const rest = named.length > groupLimit ? [{ value: '', rest: true as const, label: t('Autres valeurs ({count})', { count: named.length - groupLimit }), rows: order.filter(row => named.slice(groupLimit).some(value => found.get(value)!.includes(row))) }] : [];
  return [...groups, ...rest].filter(({ rows }) => rows.length);
}

/** Colonnes d’une vue. Si on a retiré les seules qu’elle montrait, elle les montre toutes plutôt que rien. */
export function shownColumns({ hidden }: TableView, count: number) {
  const columns = Array.from({ length: count }, (_, column) => column), shown = columns.filter(column => !hidden.includes(column));
  return shown.length ? shown : columns;
}
