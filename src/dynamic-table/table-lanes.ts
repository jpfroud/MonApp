import { shownDate } from './shown-date.ts';
import { hiddenRanks } from '../table-view.ts';
import type { TableRows } from '../table.ts';
import type { TableStyle } from '../table-style.ts';
import { checkedCell, choiceOf, columnChoices, isCheckValue, leadColumn } from './dynamic-table.ts';
import { t, tc } from '../i18n/text.ts';

export interface LaneCard { row: number; title: string; details: string[] }
export interface Lane { value: string; label: string; cards: LaneCard[] }

/** Contenu de la vue « Colonnes », le même à l’écran et dans un export. */
export function tableLanes(rows: TableRows, style: TableStyle, group: number): Lane[] {
  const { columns } = style.dynamic!;
  const masked = hiddenRanks(style.hidden?.rows, rows.length), maskedColumns = hiddenRanks(style.hidden?.columns, rows[0].length);
  const choices = columnChoices(rows, group, columns[group]?.list), lead = leadColumn(style, rows[0].length);
  const card = (row: number): LaneCard => ({ row, title: rows[row][lead].trim() || tc('carte', 'Sans titre'),
    details: rows[row].flatMap((cell, column) => column !== lead && column !== group && !maskedColumns.has(column) && cell.trim()
      ? [columns[column]?.kind === 'check' && isCheckValue(cell) ? cell === checkedCell ? rows[0][column] || tc('case cochée', 'Fait') : '' : columns[column]?.kind === 'date' ? shownDate(cell.trim()) : cell.trim()] : []).filter(Boolean) });
  return ['', ...choices].map(value => ({ value, label: value || t('Sans choix'),
    cards: rows.flatMap((row, index) => index && !masked.has(index) && row.some(cell => cell.trim()) && choiceOf(row[group]) === value ? [card(index)] : []) }))
    // Sans carte à ranger, « Sans choix » n’a rien à montrer.
    .filter(({ value, cards }) => value || cards.length || !choices.length);
}
