import { shownDate } from './shown-date.ts';
import { hiddenRanks } from '../table-view.ts';
import type { TableRows } from '../table.ts';
import type { TableStyle } from '../table-style.ts';
import { firstLanes, type TableView } from './dynamic-table-style.ts';
import { viewRows } from './table-views.ts';
import { checkedCell, choiceOf, columnChoices, isCheckValue, leadColumn } from './dynamic-table.ts';
import { t, tc } from '../i18n/text.ts';

export interface LaneCard { row: number; title: string; details: string[] }
export interface Lane { value: string; label: string; cards: LaneCard[] }

/** Contenu de la vue « Colonnes », le même à l’écran et dans un export. */
export function tableLanes(rows: TableRows, style: TableStyle, group: number, view?: TableView): Lane[] {
  const { columns } = style.dynamic!;
  // « Colonnes » d’une page 1.0.5 suit les colonnes masquées de « Tableau » ; une vue ajoutée a les siennes.
  const own = view && view.id !== firstLanes, maskedColumns = new Set([...own ? [] : hiddenRanks(style.hidden?.columns, rows[0].length), ...view?.hidden ?? []]);
  const order = viewRows(rows, style, view), check = columns[group]?.kind === 'check';
  const shown = rows[0].findIndex((_, column) => !maskedColumns.has(column)), lead = shown < 0 ? leadColumn(style, rows[0].length) : shown;
  const choices = check ? [checkedCell] : columnChoices(rows, group, columns[group]);
  const card = (row: number): LaneCard => ({ row, title: rows[row][lead].trim() || tc('carte', 'Sans titre'),
    details: rows[row].flatMap((cell, column) => column !== lead && column !== group && !maskedColumns.has(column) && cell.trim()
      ? [columns[column]?.kind === 'check' && isCheckValue(cell) ? cell === checkedCell ? rows[0][column] || tc('case cochée', 'Fait') : '' : columns[column]?.kind === 'date' ? shownDate(cell.trim()) : cell.trim()] : []).filter(Boolean) });
  return ['', ...choices].map(value => ({ value, label: check ? value ? t('Coché') : t('Non coché') : value || t('Sans choix'),
    cards: order.flatMap(index => rows[index].some(cell => cell.trim()) && choiceOf(rows[index][group]) === value ? [card(index)] : []) }))
    // Sans carte à ranger, « Sans choix » n’a rien à montrer.
    .filter(({ value, cards }) => value || cards.length || check || !choices.length);
}
