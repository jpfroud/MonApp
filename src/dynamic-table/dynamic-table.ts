import type { BoardObject } from '../model';
import { isCalendarDate } from '../../server/table-field-data.mjs';
import { cellOrder } from '../cell-order.ts';
import { parseTableText, serializeTableText, type TableRows } from '../table.ts';
import { tableCapacity } from '../table-capacity.ts';
import type { TableContentChange } from '../table-structure';
import { hiddenRanks } from '../table-view.ts';
import { emptyTableStyle, followCell, insertIndex, readTableStyle, reorderTableStyle, writeTableStyle, type TableCell, type TableStyle } from '../table-style.ts';
import { choiceLists, type ColumnKind, type DynamicColumn, type DynamicStyle } from './dynamic-table-style.ts';
import { language, plural, t, tc } from '../i18n/text.ts';

export const kindLabels: Record<ColumnKind, string> = { text: t('Texte'), choice: t('Choix'), check: t('Case à cocher'), date: t('Date'), person: t('Personne') };
export const checkedCell = '☑';
/** Une case, cochée ou non ; tout autre texte n’en est pas une. */
export const isCheckValue = (text: string) => !text.trim() || text === checkedCell;
export const calculatedColumn = t('Cette colonne est calculée : modifiez sa formule dans les propriétés.');
/** Un même choix s’écrit avec un accent composé ou décomposé selon l’appareil : il se compare toujours composé. */
export const choiceOf = (cell: string | undefined) => cell?.trim().normalize('NFC') ?? '';
const columnWidth = 240, narrowColumn = 160, rowHeight = 56, startRows = 5;

/** Nom choisi pour ce tableau. Celui qu’il porte en naissant ne distingue rien : il ne compte pas. */
export function chosenTableName(table: Pick<BoardObject, 'type' | 'points'>) {
  const name = dynamicStyleOf(table)?.name;
  return name === bornName ? undefined : name;
}

/** Nom enregistré à la naissance, le même dans toutes les langues ; à l’écran, chacun le lit dans la sienne. */
const bornName = 'Tableau'; // hors traduction : valeur enregistrée
export const shownTableName = ({ name }: DynamicStyle) => !name || name === bornName ? tc('à cases', 'Tableau') : name;

export const dynamicStyleOf = (table: Pick<BoardObject, 'type' | 'points'> | undefined): DynamicStyle | undefined =>
  table?.type === 'table' && table.points?.length ? readTableStyle(table.points).dynamic : undefined;

export type TableStart = 'tasks' | 'decisions' | 'ideas' | 'blank' | 'skip';
interface Template { name: string; heads: string[]; columns: (DynamicColumn | undefined)[]; group?: number }
const templates: Record<TableStart, Template> = {
  tasks: { name: t('Suivi des tâches'), heads: [t('Tâche'), proposedWords(1).head, t('Responsable'), t('Échéance')], columns: [undefined, { kind: 'choice', list: 1 }, { kind: 'person' }, { kind: 'date' }], group: 1 },
  decisions: { name: t('Décisions'), heads: [t('Décision'), proposedWords(2).head, t('Décidée par'), tc('date', 'Le')], columns: [undefined, { kind: 'choice', list: 2 }, { kind: 'person' }, { kind: 'date' }], group: 1 },
  ideas: { name: t('Idées'), heads: [t('Idée'), proposedWords(3).head, t('Proposée par'), t('Vue ensemble')], columns: [undefined, { kind: 'choice', list: 3 }, { kind: 'person' }, { kind: 'check' }], group: 1 },
  blank: { name: bornName, heads: [t('Nom'), t('Détail'), tc('remarque', 'Note')], columns: [] },
  skip: { name: bornName, heads: [t('Nom')], columns: [] },
};

/** Posé étroit, au téléphone, le tableau resserre ses colonnes, sans que leur titre passe sous ses deux commandes. */
const sized = (columns: number, room: number) => ({ columns: Array.from({ length: columns }, () => room < dynamicTableSize.w ? Math.max(narrowColumn, room / columns) : columnWidth), rows: Array.from({ length: startRows + 1 }, () => rowHeight) });
export const dynamicTableSize = { w: columnWidth * 3, h: rowHeight * (startRows + 1) };

/** Tableau tel qu’il arrive sur le canevas, sa question de départ encore posée. */
export function newDynamicTable(): Pick<BoardObject, 'text' | 'points' | 'stroke' | 'strokeWidth'> {
  return { text: serializeTableText([[t('Nom')], ...Array.from({ length: startRows }, () => [''])]),
    points: writeTableStyle({ ...emptyTableStyle, dynamic: { name: bornName, asking: true, columns: [] } }), stroke: '#c9ccd8', strokeWidth: 1 };
}

/** Réglages d’un tableau dynamique fait de cellules collées : leur première ligne nomme ses colonnes. */
export const pastedDynamicPoints = () => writeTableStyle({ ...emptyTableStyle, dynamic: { name: bornName, columns: [] } });

export function startDynamicTable(table: BoardObject, rows: TableRows, start: TableStart): TableContentChange | string {
  const style = readTableStyle(table.points);
  if (!style.dynamic?.asking) return t('Quelqu’un vient de commencer ce tableau.');
  const { name, heads, columns, group } = templates[start];
  // Un contenu arrivé par une page plus ancienne ne s’efface pas : la question disparaît seulement.
  if (rows[0].length > 1 || rows.some((row, index) => index && row.some(Boolean))) return changeDynamic(table, ({ asking: _, ...rest }) => rest);
  const { dynamic } = style;
  return { rows: [heads, ...Array.from({ length: startRows }, () => heads.map(() => ''))],
    order: { rows: Array.from({ length: startRows + 1 }, (_, row) => row < rows.length ? row : null), columns: heads.map((_, column) => column ? null : 0) },
    sizes: sized(heads.length, table.w),
    style: { ...emptyTableStyle, dynamic: { name: dynamic.name === bornName ? name : dynamic.name, columns, ...(group !== undefined && { group }) } } };
}

function changeDynamic(table: BoardObject, next: (dynamic: DynamicStyle) => DynamicStyle): TableContentChange | string {
  const style = readTableStyle(table.points);
  return style.dynamic ? { style: { ...style, dynamic: next(style.dynamic) } } : t('Ce tableau n’est plus dynamique.');
}

export const renameTable = (table: BoardObject, name: string) => changeDynamic(table, dynamic => ({ ...dynamic, name }));

/** Valeurs de cette colonne que ce type ne saurait pas lire : le changement est refusé, aucune ne se perd. */
export function misfits(rows: TableRows, column: number, kind: ColumnKind) {
  const reads = kind === 'date' ? isCalendarDate : kind === 'check' ? isCheckValue : () => true;
  return rows.slice(1).filter(row => row[column]?.trim() && !reads(row[column].trim())).length;
}

export function setColumnKind(table: BoardObject, column: number, kind: ColumnKind): TableContentChange | string {
  const rows = parseTableText(table.text);
  if (misfits(rows, column, kind)) return t('Cette colonne contient des valeurs que ce type ne sait pas lire. Elle garde le sien.');
  return changeDynamic(table, dynamic => {
    const columns = Array.from({ length: rows[0].length }, (_, index) => dynamic.columns[index]);
    columns[column] = kind === 'text' ? undefined : columns[column]?.kind === kind ? columns[column] : { kind };
    const { group, ...rest } = dynamic;
    return { ...rest, columns, ...(group !== undefined && (group !== column || kind === 'choice') && { group }) };
  });
}

/** Colonne qui regroupe la vue « Colonnes » : celle qu’on a retenue, sinon la première colonne de choix. */
export function groupColumn({ group, columns }: DynamicStyle, count: number) {
  if (group !== undefined && group < count && columns[group]?.kind === 'choice') return group;
  const found = columns.findIndex((column, index) => index < count && column?.kind === 'choice');
  return found < 0 ? undefined : found;
}

/** Ajoute la vue « Colonnes », et une colonne « État » si rien ne permet encore de regrouper. */
export function addLanes(table: BoardObject, rows: TableRows): TableContentChange | string {
  const style = readTableStyle(table.points);
  if (!style.dynamic) return t('Ce tableau n’est plus dynamique.');
  const found = groupColumn(style.dynamic, rows[0].length);
  if (found !== undefined) return changeDynamic(table, dynamic => ({ ...dynamic, lanes: true, group: found }));
  const count = rows[0].length;
  const order = { rows: rows.map((_, row) => row), columns: insertIndex(count, count) };
  const next = reorderTableStyle(style, order);
  const columns = Array.from({ length: count + 1 }, (_, index) => index === count ? { kind: 'choice' as const, list: 1 } : style.dynamic!.columns[index]);
  return { rows: rows.map((row, index) => [...row, index ? '' : proposedWords(1).head]), order, style: { ...next, dynamic: { ...next.dynamic!, lanes: true, group: count, columns } } };
}

export const removeLanes = (table: BoardObject) => changeDynamic(table, ({ lanes: _, ...dynamic }) => dynamic);

/** Une liste dans la langue du tableau : celle dont il porte déjà le plus de mots, titre compris, sinon celle de la page. « Status » ne prouve rien : il s’écrit aussi en français. */
function proposedWords(list: number, written: readonly string[] = []) {
  const words: Readonly<Record<string, readonly string[]>> = choiceLists[list] ?? {};
  const known = (of: string) => written.filter(word => word !== 'Status' && words[of].includes(word)).length;
  const [best] = Object.keys(words).sort((first, second) => known(second) - known(first) || Number(second === language) - Number(first === language));
  const [head = '', ...choices] = words[best] ?? [];
  return { head, choices };
}

/** Choix d’une colonne : la liste proposée d’office, puis ce qui est déjà écrit, dans l’ordre des lignes. */
export function columnChoices(rows: TableRows, column: number, list = 0): string[] {
  const written = rows.map(row => choiceOf(row[column]));
  return [...new Set([...proposedWords(list, written).choices, ...written.slice(1).filter(Boolean)])];
}

/** Range les lignes d’après une colonne, pour tout le monde. Les cellules vides restent en bas ; l’en-tête ne bouge pas. */
export function sortRows(table: BoardObject, column: number, direction: 1 | -1): TableContentChange | string {
  const rows = parseTableText(table.text), style = readTableStyle(table.points);
  if (style.merges.some(({ rows: spanned }) => spanned > 1)) return t('Défusionnez les lignes de ce tableau avant de le trier.');
  const order = sortedRows(rows, column, direction, style.dynamic?.columns[column]);
  if (order.every((from, index) => from === index)) return {};
  const moved = { rows: order, columns: rows[0].map((_, index) => index) };
  return { rows: order.map(from => rows[from]), order: moved, style: reorderTableStyle(style, moved) };
}

function sortedRows(rows: TableRows, column: number, direction: 1 | -1, kind?: DynamicColumn) {
  const values = rows.map(row => choiceOf(row[column]));
  const choices = kind?.kind === 'choice' ? columnChoices(rows, column, kind.list) : undefined;
  const compare = choices ? (first: number, second: number) => choices.indexOf(values[first]) - choices.indexOf(values[second])
    : cellOrder(values.map((value, index) => index ? value : ''));
  const lines = values.map((_, index) => index).slice(1);
  return [0, ...lines.filter(index => values[index]).sort((first, second) => direction * compare(first, second) || first - second), ...lines.filter(index => !values[index])];
}

/** Sens dans lequel une colonne est déjà rangée ; rien si toutes ses valeurs se valent. */
export function sortDirection(table: BoardObject, column: number): 1 | -1 | undefined {
  const rows = parseTableText(table.text), kind = dynamicStyleOf(table)?.columns[column];
  if (new Set(rows.slice(1).map(row => row[column]?.trim()).filter(Boolean)).size < 2) return;
  return ([1, -1] as const).find(direction => sortedRows(rows, column, direction, kind).every((from, index) => from === index));
}

/** Valeur choisie d’un geste, sans saisie ouverte : elle suit sa ligne si le tableau a bougé, et se refuse si quelqu’un l’a déjà changée. `before` : valeur attendue, si la personne vient elle-même de la changer. */
export function chooseValue(rows: TableRows, base: string | undefined, { row, column }: TableCell, text: string, before?: string, fields?: readonly { formula?: unknown }[] | null): TableContentChange | string {
  if (fields?.[column]?.formula) return calculatedColumn;
  const seen = parseTableText(base).map((cells, index) => index === row && before !== undefined ? cells.map((cell, at) => at === column ? before : cell) : cells);
  const place = followCell(seen, rows, { row, column });
  // Des lignes en plus ou en moins : la place déduite ne vaut que si la ligne est restée la même.
  const moved = place && rows.length !== seen.length && JSON.stringify(rows[place.row]) !== JSON.stringify(seen[row]);
  if (!place || moved || rows[place.row][place.column] !== seen[row]?.[column]) return t('Cette cellule vient d’être modifiée par quelqu’un d’autre.');
  return { rows: rows.map((cells, index) => index === place.row ? cells.map((cell, at) => at === place.column ? text : cell) : cells) };
}

/** Colonne qui nomme les lignes : la première qu’on voit. */
export function leadColumn(style: TableStyle, count: number) {
  const hidden = hiddenRanks(style.hidden?.columns, count);
  return Math.max(0, Array.from({ length: count }, (_, column) => column).findIndex(column => !hidden.has(column)));
}

/** Une ligne par texte : les lignes vides qu’on voit d’abord, puis de nouvelles en bas. `choices` : valeur de la colonne de choix où chacun a été lâché. */
export function addTextRows(table: BoardObject, rows: TableRows, texts: readonly string[], choices?: { column: number; values: readonly (string | undefined)[] }): TableContentChange | string {
  const style: TableStyle = readTableStyle(table.points);
  const hidden = hiddenRanks(style.hidden?.rows, rows.length), lead = leadColumn(style, rows[0].length);
  const free = rows.flatMap((row, index) => index && !hidden.has(index) && !row.some(cell => cell.trim()) && !style.merges.some(merge => merge.row <= index && index < merge.row + merge.rows) ? [index] : []);
  const missing = Math.max(0, texts.length - free.length);
  if (rows.length + missing > tableCapacity.rows) {
    const room = free.length + tableCapacity.rows - rows.length;
    return room ? plural(room, 'Ce tableau n’a plus que {room} ligne : déposez moins de post-it.', 'Ce tableau n’a plus que {room} lignes : déposez moins de post-it.', { room }) : t('Ce tableau a déjà ses {count} lignes.', { count: tableCapacity.rows - 1 });
  }
  const next = [...rows.map(row => [...row]), ...Array.from({ length: missing }, () => rows[0].map(() => ''))];
  const places = [...free, ...Array.from({ length: missing }, (_, index) => rows.length + index)];
  texts.forEach((text, index) => {
    const value = choices?.values[index];
    if (value && choices!.column !== lead) next[places[index]][choices!.column] = value;
    next[places[index]][lead] = text;
  });
  if (!missing) return { rows: next };
  const order = { rows: next.map((_, index) => index < rows.length ? index : null), columns: rows[0].map((_, index) => index) };
  return { rows: next, order, style: reorderTableStyle(style, order) };
}

/** Un post-it verrouillé, dessiné, avec une étiquette ou un lien perdrait dans une cellule ce qu’il porte : il ne devient pas une ligne. */
export const plainNote = (note: BoardObject) => note.type === 'sticky' && Boolean(note.text?.trim()) && !note.locked && !note.stickySketch && !note.tags?.length && !note.linkUrl;

/** Ordre de lecture : de haut en bas par rangées, puis de gauche à droite. */
export function readingOrder<T extends Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>>(notes: readonly T[]): T[] {
  const lines: T[][] = [];
  for (const note of [...notes].sort((first, second) => first.y - second.y)) {
    const line = lines[lines.length - 1];
    if (line && note.y + note.h / 2 < line[0].y + line[0].h) line.push(note);
    else lines.push([note]);
  }
  return lines.flatMap(line => line.sort((first, second) => first.x - second.x));
}
