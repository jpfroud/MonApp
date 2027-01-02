import type { BoardObject } from '../model';
import { isCalendarDate } from '../../server/table-field-data.mjs';
import { cellOrder } from '../cell-order.ts';
import { parseTableText, serializeTableText, type TableRows } from '../table.ts';
import { tableCapacity } from '../table-capacity.ts';
import type { TableContentChange } from '../table-structure';
import { hiddenRanks } from '../table-view.ts';
import { emptyTableStyle, followCell, insertIndex, readTableStyle, reorderTableStyle, writeTableStyle, type TableCell, type TableStyle } from '../table-style.ts';
import { halfWidth, withoutGroups } from '../written-number.ts';
import { completeWebAddress } from '../links/web-address.ts';
import { choiceLists, extrasFit, extrasOf, firstLanes, gridView, optionLimit, optionName, tableViewLimit, viewName, type ColumnKind, type ColumnOption, type DynamicColumn, type DynamicStyle, type TableView } from './dynamic-table-style.ts';
import { writeStyledWords } from '../table-cells/table-words.ts';
import { language, plural, t, tc } from '../i18n/text.ts';

export const kindLabels: Record<ColumnKind, string> = { text: t('Texte'), choice: t('Choix'), check: t('Case à cocher'), date: t('Date'), person: t('Personne'),
  paragraph: t('Paragraphe'), number: t('Nombre'), multi: t('Choix multiple'), url: t('Adresse web') };
export const checkedCell = '☑';
/** Une case, cochée ou non ; tout autre texte n’en est pas une. */
export const isCheckValue = (text: string) => !text.trim() || text === checkedCell;
export const calculatedColumn = t('Cette colonne est calculée : modifiez sa formule dans les propriétés.');
/** Un même choix s’écrit avec un accent composé ou décomposé selon l’appareil : il se compare toujours composé. */
export const choiceOf = (cell: string | undefined) => cell?.trim().normalize('NFC') ?? '';
/** Plusieurs choix d’une cellule s’écrivent séparés par une virgule. */
export const multiValues = (cell: string | undefined) => [...new Set((cell ?? '').split(',').map(choiceOf).filter(Boolean))];
/** « 1 250,5 », « -3 % » ou « 12 € » se lisent comme des nombres. */
export function numberOf(cell: string | undefined): number | undefined {
  const plain = halfWidth(cell ?? '').replace(/\s/gu, '').replace(/^([+\-\u2212]?)\p{Sc}/u, '$1').replace(/[%\p{Sc}]$/u, '').replace(/^\u2212/u, '-');
  const written = withoutGroups(plain).replace(',', '.');
  return /^[+-]?(\d+(\.\d*)?|\.\d+)$/u.test(written) ? Number(written) : undefined;
}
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
  if (!style.dynamic) return t('Ce tableau n’est plus dynamique.');
  const dynamic = next(style.dynamic);
  if (dynamic !== style.dynamic && style.dynamic.newer && (dynamic.views !== style.dynamic.views || dynamic.columns !== style.dynamic.columns)) return t('Rechargez la page : ce tableau a été réglé avec une version plus récente.');
  const w = writeStyledWords(style.words);
  return extrasFit({ ...extrasOf(dynamic), w }, { ...extrasOf(style.dynamic), w }) ? { style: { ...style, dynamic } } : t('Ce tableau a trop de choix ou de vues.');
}

export const renameTable = (table: BoardObject, name: string) => changeDynamic(table, dynamic => ({ ...dynamic, name }));

/** Valeurs de cette colonne que ce type ne saurait pas lire : le changement est refusé, aucune ne se perd. */
export function misfits(rows: TableRows, column: number, kind: ColumnKind) {
  const reads = kind === 'date' ? isCalendarDate : kind === 'check' ? isCheckValue : kind === 'number' ? (value: string) => numberOf(value) !== undefined
    : kind === 'url' ? (value: string) => Boolean(completeWebAddress(value)) : () => true;
  return rows.slice(1).filter(row => row[column]?.trim() && !reads(row[column].trim())).length;
}

/** Passer d’un choix à plusieurs, ou l’inverse, couperait ou collerait les valeurs qui portent une virgule. */
export function separated(table: BoardObject, rows: TableRows, column: number, kind: ColumnKind) {
  const now = dynamicStyleOf(table)?.columns[column], crossing = kind === 'multi' && now?.kind === 'choice' || kind === 'choice' && now?.kind === 'multi';
  return crossing ? rows.slice(1).filter(row => row[column].includes(',')).length + (kind === 'multi' ? now?.options?.filter(({ name }) => name.includes(',')).length ?? 0 : 0) : 0;
}

export function setColumnKind(table: BoardObject, column: number, kind: ColumnKind): TableContentChange | string {
  const rows = parseTableText(table.text);
  if (misfits(rows, column, kind) || separated(table, rows, column, kind)) return t('Cette colonne contient des valeurs que ce type ne sait pas lire. Elle garde le sien.');
  return changeDynamic(table, dynamic => {
    const columns = Array.from({ length: rows[0].length }, (_, index) => dynamic.columns[index]);
    columns[column] = kind === 'text' ? undefined : columns[column]?.kind === kind ? columns[column]
      : { kind, ...((kind === 'choice' || kind === 'multi') && columns[column]?.options && { options: columns[column]!.options }) };
    const { group, ...rest } = dynamic;
    return { ...rest, columns, ...(group !== undefined && (group !== column || groupable(kind)) && { group }) };
  });
}

/** Types d’après lesquels des lignes se rangent en colonnes. */
export const groupable = (kind: ColumnKind | undefined) => kind === 'choice' || kind === 'person' || kind === 'check';

/** Colonne qui regroupe la vue « Colonnes » : celle qu’on a retenue, sinon la première colonne de choix. */
export function groupColumn({ group, columns }: DynamicStyle, count: number) {
  if (group !== undefined && group < count && groupable(columns[group]?.kind)) return group;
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

/** Face à un serveur 1.0.5, qui ne garde qu’une vue. */
export const removeLanes = (table: BoardObject) => changeDynamic(table, ({ lanes: _, ...dynamic }) => dynamic);

/** Toutes les vues, dans leur ordre : « Tableau » d’abord, puis « Colonnes » quand rien n’a été rangé autrement. */
export function tableViews(dynamic: DynamicStyle): TableView[] {
  const views = [...dynamic.views ?? []], plain = { name: '', filters: [], hidden: [] };
  if (!views.some(({ id }) => id === gridView)) views.unshift({ id: gridView, type: 'table', ...plain });
  if (dynamic.lanes && !views.some(({ id }) => id === firstLanes)) views.splice(1, 0, { id: firstLanes, type: 'lanes', ...plain });
  return views.map(view => view.id === firstLanes ? { ...view, group: dynamic.group } : view);
}
export const shownViewName = ({ name, type }: TableView) => name || (type === 'lanes' ? t('Colonnes') : tc('à cases', 'Tableau'));

/** Colonne d’après laquelle une vue se range ; toujours connue pour des colonnes dès que le tableau en a une qui convient. */
export function viewGroup(dynamic: DynamicStyle, view: TableView, count: number) {
  if (view.type === 'lanes') return groupColumn({ ...dynamic, group: view.group }, count);
  return view.group !== undefined && view.group < count ? view.group : undefined;
}

/** Vue ajoutée que quelqu’un regarde ; rien pour « Tableau », que le canevas peint lui-même, ou si elle vient d’être retirée. */
export function overlayView(dynamic: DynamicStyle | undefined, id: string | undefined, count = Infinity): TableView | undefined {
  if (!dynamic || dynamic.asking || !id || id === gridView) return;
  const view = tableViews(dynamic).find(view => view.id === id);
  return view && (view.type === 'table' || viewGroup(dynamic, view, count) !== undefined) ? view : undefined;
}

const changeViews = (table: BoardObject, next: (views: TableView[]) => TableView[] | string): TableContentChange | string => {
  let refusal: string | undefined;
  const change = changeDynamic(table, dynamic => {
    const views = next(tableViews(dynamic));
    if (typeof views === 'string') { refusal = views; return dynamic; }
    const { group: _, lanes: __, ...rest } = dynamic, first = views.find(({ id }) => id === firstLanes), group = first ? first.group : dynamic.group;
    return { ...rest, views, ...(first && { lanes: true as const }), ...(group !== undefined && { group }) };
  });
  return refusal ?? change;
};
const gone = t('Cette vue vient d’être supprimée.');
const freeName = (views: readonly TableView[], wanted: string) => {
  const names = new Set(views.map(shownViewName));
  for (let number = 1; ; number++) { const name = number === 1 ? wanted : `${Array.from(wanted).slice(0, 35).join('')} ${number}`; if (!names.has(name)) return name; }
};
const full = t('Un tableau garde {count} vues au plus.', { count: tableViewLimit });

/** Part de la vue telle qu’elle est au moment d’écrire : deux réglages rapprochés, ou à deux, s’ajoutent. */
export type ViewChange = (view: TableView) => Partial<Omit<TableView, 'id' | 'type'>> | string;

/** `from` : vue à dupliquer. */
export const addView = (table: BoardObject, id: string, type: TableView['type'], from?: string) => changeViews(table, views => {
  // Un envoi repris après une coupure ne crée pas la vue deux fois.
  if (views.some(view => view.id === id)) return views;
  if (views.length >= tableViewLimit) return full;
  const source = views.find(view => view.id === from);
  if (from && !source) return gone;
  const view: TableView = source ? { ...source, id, name: freeName(views, t('{name}, copie', { name: shownViewName(source) })) }
    : { id, type, name: freeName(views, shownViewName({ type, name: '' } as TableView)), filters: [], hidden: [] };
  const at = source ? views.indexOf(source) + 1 : views.length;
  return [...views.slice(0, at), view, ...views.slice(at)];
});
export const changeView = (table: BoardObject, id: string, next: ViewChange) => changeViews(table, views => {
  const at = views.findIndex(view => view.id === id), patch = at < 0 ? gone : next(views[at]);
  if (typeof patch === 'string') return patch;
  views[at] = { ...views[at], ...patch, name: patch.name === undefined ? views[at].name : viewName(patch.name) };
  return views;
});
export const moveView = (table: BoardObject, id: string, step: 1 | -1) => changeViews(table, views => {
  const from = views.findIndex(view => view.id === id), to = from + step;
  if (from < 0) return gone;
  if (!views[to]) return views;
  [views[from], views[to]] = [views[to], views[from]];
  return views;
});
export const removeView = (table: BoardObject, id: string) => changeViews(table, views => id === gridView ? views : views.filter(view => view.id !== id));

/** Choix d’une colonne tels qu’ils se règlent : ceux déjà réglés, sinon la liste proposée ; puis ceux qu’on a seulement écrits. */
export function columnOptions(rows: TableRows, column: number, setting: DynamicColumn | undefined): ColumnOption[] {
  const known = new Map(setting?.options?.map(option => [option.name, option]));
  return columnChoices(rows, column, setting).map(name => known.get(name) ?? { name, color: '' });
}

/** Lignes dont la cellule porte ce choix. */
export const optionRows = (rows: TableRows, column: number, name: string, multi: boolean) =>
  rows.flatMap((row, index) => index && (multi ? multiValues(row[column]).includes(name) : choiceOf(row[column]) === name) ? [index] : []);

export type OptionChange = { do: 'add'; name: string } | { do: 'rename'; name: string; to: string } | { do: 'color'; name: string; color: string }
  | { do: 'move'; name: string; step: 1 | -1 } | { do: 'remove'; name: string };

export function changeOptions(table: BoardObject, rows: TableRows, column: number, change: OptionChange, fields?: readonly { formula?: unknown }[] | null): TableContentChange | string {
  const setting = dynamicStyleOf(table)?.columns[column], multi = setting?.kind === 'multi';
  if (setting?.kind !== 'choice' && !multi) return t('Cette colonne n’a plus de choix.');
  let options = columnOptions(rows, column, setting), next: TableRows | undefined;
  const index = options.findIndex(({ name }) => name === change.name);
  // Une colonne peut porter bien plus de valeurs que de choix réglables : seuls s’enregistrent alors les choix déjà réglés et celui qu’on touche.
  const kept = new Set([...setting.options?.map(({ name }) => name) ?? proposedWords(setting.list ?? 0, rows.map(row => choiceOf(row[column]))).choices, change.name]);
  if (change.do !== 'add' && index < 0) return t('Ce choix vient d’être retiré ou renommé.');
  if (change.do === 'add' || change.do === 'rename') {
    const name = optionName(change.do === 'add' ? change.name : change.to);
    if (!name) return t('Donnez un nom à ce choix.');
    if (multi && name.includes(',')) return t('Dans un choix multiple, la virgule sépare les choix : retirez-la du nom.');
    if (options.some((option, at) => option.name === name && at !== index)) return t('Ce choix existe déjà.');
    if (change.do === 'add') options = [...options, { name, color: '' }];
    else {
      if (optionRows(rows, column, change.name, multi).length) {
        if (fields?.[column]?.formula) return calculatedColumn;
        next = rows.map((row, at) => at === 0 ? row : row.map((cell, rank) => rank !== column ? cell : multi
          ? multiValues(cell).includes(change.name) ? multiValues(cell).map(value => value === change.name ? name : value).join(', ') : cell : choiceOf(cell) === change.name ? name : cell));
      }
      options = options.map((option, at) => at === index ? { ...option, name } : option);
    }
    kept.add(name);
  } else if (change.do !== 'remove' && optionName(change.name) !== change.name) return t('Ce choix est trop long pour être réglé : renommez-le d’abord.');
  else if (change.do === 'color') options = options.map((option, at) => at === index ? { ...option, color: change.color } : option);
  else if (change.do === 'move') {
    if (options[index + change.step]) kept.add(options[index + change.step].name);
    if (options[index + change.step]) [options[index], options[index + change.step]] = [options[index + change.step], options[index]];
  } else {
    if (optionRows(rows, column, change.name, multi).length) return t('Ce choix est encore utilisé : changez d’abord ces cellules.');
    options = options.filter((_, at) => at !== index);
  }
  options = options.filter(({ name }) => optionName(name) === name);
  if (options.length > optionLimit) options = options.filter(({ name }) => kept.has(name));
  if (options.length > optionLimit) return t('Une colonne garde {count} choix réglés au plus.', { count: optionLimit });
  const styled = changeDynamic(table, dynamic => ({ ...dynamic, columns: Array.from({ length: rows[0].length }, (_, at) => at === column ? { ...setting, options } : dynamic.columns[at]),
    // Un filtre suit le nouveau nom de son choix.
    ...(change.do === 'rename' && dynamic.views && { views: dynamic.views.map(view => ({ ...view, filters: view.filters.map(filter => filter.column === column && (filter.test === 'is' || filter.test === 'not') && choiceOf(filter.value) === change.name
      ? { ...filter, value: optionName(change.to) } : filter) })) }) }));
  return typeof styled === 'string' || !next ? styled : { ...styled, rows: next };
}

/** Une liste dans la langue du tableau : celle dont il porte déjà le plus de mots, titre compris, sinon celle de la page. « Status » ne prouve rien : il s’écrit aussi en français. */
function proposedWords(list: number, written: readonly string[] = []) {
  const words: Readonly<Record<string, readonly string[]>> = choiceLists[list] ?? {};
  const known = (of: string) => written.filter(word => word !== 'Status' && words[of].includes(word)).length;
  const [best] = Object.keys(words).sort((first, second) => known(second) - known(first) || Number(second === language) - Number(first === language));
  const [head = '', ...choices] = words[best] ?? [];
  return { head, choices };
}

/** Choix d’une colonne : la liste proposée d’office, puis ce qui est déjà écrit, dans l’ordre des lignes. */
export function columnChoices(rows: TableRows, column: number, setting?: DynamicColumn): string[] {
  const written = rows.map(row => choiceOf(row[column]));
  return [...new Set([...setting?.options?.map(({ name }) => name) ?? proposedWords(setting?.list ?? 0, written).choices,
    ...setting?.kind === 'multi' ? rows.slice(1).flatMap(row => multiValues(row[column])) : written.slice(1).filter(Boolean)])];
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

export function sortedRows(rows: TableRows, column: number, direction: 1 | -1, kind?: DynamicColumn) {
  const values = rows.map(row => choiceOf(row[column]));
  const choices = kind?.kind === 'choice' ? columnChoices(rows, column, kind) : undefined;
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
