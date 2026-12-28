import { plainText } from '../server/plain-text.mjs';
import { serializeTableText, tableCellLimit, type TableRows } from '../server/table-text.mjs';
import { tableCapacity } from './table-capacity.ts';
import { isCalendarDate, type FieldKind } from '../server/table-field-data.mjs';
import type { BoardObject, Point } from './model';
import { cellOrder } from './cell-order.ts';
import { fittedTable } from './table-size.ts';
import { locale, t } from './i18n/text.ts';

export { parseTableText, serializeTableText, tableCellLimit, tableColumnLimit, tableRowLimit, type TableRows } from '../server/table-text.mjs';

export const csvFileByteLimit = 256 * 1024;
export const fieldKindLabels: Record<FieldKind, string> = { text: t('Texte'), decimal: t('Décimal'), date: t('Date') };

export function requiresCsvFormulaEscape(value: string): boolean {
  return /^[\s\u0000-\u001F\u007F\u200B\uFEFF]*[=+\-@＝＋－＠]/u.test(value) || /^[\t\r\n]/.test(value);
}

/** Une apostrophe déjà écrite devant une formule en reçoit une aussi : relue, elle ne se confond pas avec celle de la protection. */
const takesApostrophe = (value: string) => requiresCsvFormulaEscape(value.replace(/^'+/u, ''));

function csvCell(value: string) {
  const literal = takesApostrophe(value) ? `'${value}` : value;
  return `"${literal.replaceAll('"', '""')}"`;
}

export function tableToCsv(rows: TableRows): string {
  return `\uFEFF${rows.map(row => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

export interface TableRowView {
  query: string;
  filterColumn: number | null;
  sortColumn: number | null;
  sortDirection: 'asc' | 'desc';
  filters?: { mode: 'all' | 'any'; rules: readonly TableFilterRule[] };
}

export type TableFilterOperator = 'contains' | 'equals' | 'less' | 'greater' | 'empty' | 'not-empty';
export type TableFilterDraft = { id: number; columnId: number; operator: TableFilterOperator; value: string };
type TableFilterRule = Pick<TableFilterDraft, 'operator' | 'value'> & { column: number; kind: FieldKind };

const filtersByKind: Record<FieldKind, readonly TableFilterOperator[]> = {
  text: ['contains', 'equals', 'empty', 'not-empty'],
  decimal: ['equals', 'less', 'greater', 'empty', 'not-empty'],
  date: ['equals', 'less', 'greater', 'empty', 'not-empty'],
};

export function tableFilterOperators(kind: FieldKind) { return filtersByKind[kind]; }

const foldTableText = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase(locale);

type NumericCell = { sign: number; integer: string; fraction: string };

/** Un nombre peut séparer ses milliers par des espaces, comme un tableur français les écrit : « 1 200,50 ». */
export function numericCell(value: string): NumericCell | null {
  const written = value.trim();
  return literalNumber(/^[+-]?\d{1,3}(?:[ \u00a0\u2009\u202f]\d{3})+(?:[.,]\d+)?$/u.test(written) ? written.replace(/\s/gu, '') : written);
}

/** Nombre d’une colonne « Décimal », sans espace : la seule écriture qu’elle accepte, et que ses filtres comparent. */
function literalNumber(value: string): NumericCell | null {
  const text = value.trim();
  if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/u.test(text)) return null;
  const [whole, decimal = ''] = text.replace(/^[+-]/u, '').split(/[.,]/u);
  const integer = whole.replace(/^0+/u, '');
  const fraction = decimal.replace(/0+$/u, '');
  const sign = !integer && !fraction ? 0 : text.startsWith('-') ? -1 : 1;
  return { sign, integer, fraction };
}

function compareDigits(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function compareNumericCells(left: NumericCell, right: NumericCell): number {
  if (left.sign !== right.sign) return left.sign - right.sign;
  const magnitude = left.integer.length - right.integer.length
    || compareDigits(left.integer, right.integer)
    || compareDigits(left.fraction, right.fraction);
  return left.sign * magnitude;
}

export function validTableFilterValue(kind: FieldKind, operator: TableFilterOperator, value: string): boolean {
  if (!tableFilterOperators(kind).includes(operator)) return false;
  if (operator === 'empty' || operator === 'not-empty') return true;
  const text = value.trim();
  if (kind === 'date') return isCalendarDate(text);
  if (kind === 'decimal') return literalNumber(text) !== null;
  return Boolean(text);
}

function tableFilterTest({ column, kind, operator, value }: TableFilterRule): (row: readonly string[]) => boolean {
  const expected = value.trim();
  if (operator === 'empty') return row => !row[column]?.trim();
  if (operator === 'not-empty') return row => Boolean(row[column]?.trim());
  if (kind === 'text') {
    const text = foldTableText(expected);
    return operator === 'contains'
      ? row => foldTableText(row[column] ?? '').includes(text)
      : row => foldTableText(row[column]?.trim() ?? '') === text;
  }
  const matchesOrder = (order: number) => operator === 'less' ? order < 0 : operator === 'greater' ? order > 0 : order === 0;
  if (kind === 'date') return row => {
    const date = row[column]?.trim() ?? '';
    return isCalendarDate(date) && matchesOrder(compareDigits(date, expected));
  };
  const threshold = literalNumber(expected)!;
  return row => {
    const number = literalNumber(row[column] ?? '');
    return number !== null && matchesOrder(compareNumericCells(number, threshold));
  };
}

export type TableColumnCalculation = 'count' | 'sum' | 'average' | 'min' | 'max';

const averageAdditionalDecimals = 12;
const powerOfTen = (digits: number) => 10n ** BigInt(digits);

function scaledCell(cell: NumericCell, scale: number): bigint {
  if (cell.sign === 0) return 0n;
  return BigInt(cell.integer + cell.fraction) * BigInt(cell.sign) * powerOfTen(scale - cell.fraction.length);
}

function boundedDecimal(coefficient: bigint, scale: number, approximate = false): { text: string; approximate: boolean } {
  if (coefficient === 0n) return { text: '0', approximate };
  const negative = coefficient < 0n;
  const sign = negative ? '-' : '';
  const digits = (negative ? -coefficient : coefficient).toString();
  const padded = digits.padStart(scale + 1, '0');
  const split = padded.length - scale;
  const fraction = padded.slice(split).replace(/0+$/u, '');
  const fixed = sign + padded.slice(0, split) + (fraction ? `,${fraction}` : '');
  if (fixed.length <= tableCellLimit) return { text: fixed, approximate };

  // A very long fixed result can still be exact when its trailing zeros fit in an exponent.
  let exponent = digits.length - scale - 1;
  const exponentText = (value: number) => `e${value >= 0 ? '+' : ''}${value}`;
  const significant = digits.replace(/0+$/u, '');
  const capacity = tableCellLimit - sign.length - exponentText(exponent).length - 1;
  let mantissa = significant;
  if (mantissa.length > capacity) {
    mantissa = significant.slice(0, capacity);
    if (significant[capacity] >= '5') mantissa = (BigInt(mantissa) + 1n).toString();
    if (mantissa.length > capacity) {
      exponent++;
      mantissa = '1';
    } else mantissa = mantissa.replace(/0+$/u, '');
    approximate = true;
  }
  return { text: sign + mantissa[0] + (mantissa.length > 1 ? `,${mantissa.slice(1)}` : '') + exponentText(exponent), approximate };
}

function hundredth({ sign, integer, fraction }: NumericCell): NumericCell {
  const digits = integer.padStart(2, '0');
  return { sign, integer: digits.slice(0, -2), fraction: (digits.slice(-2) + fraction).replace(/0+$/u, '') };
}

export function calculateTableColumn(rows: readonly (readonly string[])[], visibleIndices: readonly number[], column: number,
  calculation: TableColumnCalculation): { text: string; approximate: boolean } | null {
  if (!Number.isInteger(column) || column < 0 || column >= (rows[0]?.length ?? 0)) return null;
  const cells: string[] = [];
  for (const index of new Set(visibleIndices)) {
    if (index <= 0 || !Number.isInteger(index)) continue;
    const cell = rows[index]?.[column];
    if (cell?.trim()) cells.push(cell);
  }
  if (calculation === 'count') return { text: String(cells.length), approximate: false };
  // « 12,5 % » vaut 0,125 à côté d’autres nombres ; seuls entre eux, les pourcentages donnent un pourcentage.
  const percents = cells.map(cell => /%\s*$/u.test(cell) ? numericCell(cell.replace(/[\s\u00a0\u202f]*%\s*$/u, '')) : null);
  const inPercent = percents.some(Boolean) && cells.every((cell, index) => percents[index] || !numericCell(cell));
  const numbers = cells.map((cell, index) => { const percent = percents[index]; return percent ? inPercent ? percent : hundredth(percent) : numericCell(cell); }).filter(value => value !== null);
  const bounded: typeof boundedDecimal = (...of) => {
    const found = boundedDecimal(...of);
    return inPercent && found.text.length + 2 <= tableCellLimit ? { ...found, text: `${found.text} %` } : found;
  };
  if (!numbers.length) return null;

  if (calculation === 'min' || calculation === 'max') {
    const extreme = numbers.reduce((best, value) => {
      const order = compareNumericCells(value, best);
      return (calculation === 'min' ? order < 0 : order > 0) ? value : best;
    });
    return bounded(scaledCell(extreme, extreme.fraction.length), extreme.fraction.length);
  }

  let scale = numbers.reduce((greatest, value) => Math.max(greatest, value.fraction.length), 0);
  let coefficient = numbers.reduce((total, value) => total + scaledCell(value, scale), 0n);
  if (calculation === 'sum') return bounded(coefficient, scale);

  const divisor = BigInt(numbers.length);
  // Every terminating division by at most 23 data rows finishes within this bound.
  for (let digit = 0; digit < averageAdditionalDecimals && coefficient % divisor !== 0n; digit++) {
    coefficient *= 10n;
    scale++;
  }
  const remainder = coefficient % divisor;
  const direction = remainder < 0n ? -1n : 1n;
  const rounding = remainder * direction * 2n >= divisor ? direction : 0n;
  return bounded(coefficient / divisor + rounding, scale, remainder !== 0n);
}

export function tableViewRowIndices(rows: TableRows, view: TableRowView, reference: TableRows = rows): number[] {
  const columns = rows[0]?.length ?? 0;
  if (!columns) return [];
  const hasColumn = (column: number | null): column is number => column !== null && Number.isInteger(column) && column >= 0 && column < columns;
  const { query, filterColumn, sortColumn, sortDirection, filters } = view;
  const search = foldTableText(query.trim());
  const tests = filters?.rules
    .filter(rule => hasColumn(rule.column) && validTableFilterValue(rule.kind, rule.operator, rule.value))
    .map(tableFilterTest) ?? [];
  const matching: number[] = [];
  const added: number[] = [];
  for (let index = 1; index < rows.length; index += 1) {
    const row = reference[index];
    if (!row) {
      added.push(index);
      continue;
    }
    const matchesSearch = !search || (hasColumn(filterColumn)
      ? foldTableText(row[filterColumn] ?? '').includes(search)
      : row.slice(0, columns).some(cell => foldTableText(cell).includes(search)));
    if (!matchesSearch) continue;
    const matchesFilters = tests.length === 0 || (filters?.mode === 'any' ? tests.some(test => test(row)) : tests.every(test => test(row)));
    if (matchesFilters) matching.push(index);
  }
  if (hasColumn(sortColumn)) {
    const compare = cellOrder(reference.map((row, index) => index ? row[sortColumn] ?? '' : ''));
    matching.sort((a, b) => (sortDirection === 'asc' ? 1 : -1) * compare(a, b) || a - b);
  }
  return [0, ...matching, ...added];
}

/** Un même mot, accents composés ou non, ne fait qu’un groupe. */
export function groupTableRows(rows: TableRows, indices: readonly number[], column: number, reference: TableRows = rows) {
  const groups = new Map<string, number[]>();
  for (const index of indices) {
    const value = (reference[index] ?? rows[index])?.[column]?.trim().normalize('NFC') ?? '';
    const group = groups.get(value);
    if (group) group.push(index);
    else groups.set(value, [index]);
  }
  return groups;
}

const csvDelimiters = [',', ';', '\t'];

/** Cellules copiées d’un tableur : un guillemet n’y protège une cellule que s’il l’ouvre et la ferme ; sinon il s’est écrit tel quel (Écran 24"). */
export function readSheetRows(text: string): TableRows | null {
  const strict = readDelimitedRows(text, '\t');
  if (strict || !text.includes('"')) return strict;
  const rows: TableRows = [[]];
  const cell = /(?:"((?:[^"]|"")*)"(?=[\t\r\n]|$)|([^\t\r\n]*))(\t|\r\n|\r|\n|$)/gyu;
  for (let match = cell.exec(text); match; match = cell.exec(text)) {
    rows[rows.length - 1].push(match[1]?.replaceAll('""', '"') ?? match[2]);
    if (!match[3] || match[3] !== '\t' && cell.lastIndex >= text.length) break;
    if (match[3] !== '\t') rows.push([]);
  }
  return rows;
}

export function readDelimitedRows(text: string, delimiter: string): TableRows | null {
  const rows: TableRows = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  let closedQuote = false;

  function finishCell() {
    row.push(value);
    value = '';
    closedQuote = false;
  }

  function finishRow() {
    finishCell();
    rows.push(row);
    row = [];
  }

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character !== '"') value += character;
      else if (text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = false;
        closedQuote = true;
      }
    } else if (character === delimiter) {
      finishCell();
    } else if (character === '\r' || character === '\n') {
      finishRow();
      if (character === '\r' && text[index + 1] === '\n') index += 1;
    } else if (closedQuote) {
      return null;
    } else if (character === '"') {
      if (value.length) return null;
      quoted = true;
    } else {
      value += character;
    }
  }

  if (quoted) return null;
  if (closedQuote || value.length || row.length) finishRow();
  return rows;
}

function delimiterEvidence(rows: TableRows) {
  let structured = 0;
  let consistent = 0;
  const widths = new Map<number, number>();
  for (const row of rows) {
    if (row.length === 1) continue;
    structured += 1;
    const count = (widths.get(row.length) ?? 0) + 1;
    widths.set(row.length, count);
    consistent = Math.max(consistent, count);
  }
  return { structured, consistent };
}

/** L’export de Canevif met une apostrophe devant ce qu’un tableur prendrait pour une formule. Un fichier relu tel quel la rend ; tout autre la garde. */
function withoutOwnEscapes(rows: TableRows, contents: string): TableRows {
  if (!rows.some(row => row.some(cell => cell[0] === "'"))) return rows;
  const original = rows.map(row => row.map(cell => cell[0] === "'" && takesApostrophe(cell) ? cell.slice(1) : cell));
  return tableToCsv(original).slice(1) === contents ? original : rows;
}

function readTableCsv(input: string) {
  const contents = input.replace(/^\uFEFF/, '');
  if (!contents) throw new Error(t('Le fichier CSV est vide.'));
  // Excel annonce parfois son séparateur sur une première ligne, qui n’est pas une donnée.
  const announced = /^"?sep=([^"\r\n])"?(?:\r\n|\r|\n)/iu.exec(contents);
  const written = announced ? contents.slice(announced[0].length) : contents;
  if (!written) throw new Error(t('Le fichier CSV est vide.'));
  let best: { rows: TableRows; structured: number; consistent: number } | undefined;
  for (const delimiter of announced ? [announced[1]] : csvDelimiters) {
    const rows = readDelimitedRows(written, delimiter);
    if (!rows) continue;
    const { structured, consistent } = delimiterEvidence(rows);
    if (!best || structured > best.structured || (structured === best.structured && consistent > best.consistent)) {
      best = { rows, structured, consistent };
    }
  }

  if (!best) throw new Error(t('Les guillemets du CSV sont mal formés. Doublez les guillemets à l’intérieur d’une cellule entre guillemets.'));
  const columns = best.rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  if (best.rows.length > tableCapacity.rows || columns > tableCapacity.columns) {
    throw new Error(t('Une grille accepte au maximum {rows} lignes et {columns} colonnes.', { rows: tableCapacity.rows, columns: tableCapacity.columns }));
  }
  const rows = withoutOwnEscapes(best.rows.map(row => [...row, ...Array<string>(columns - row.length).fill('')]), contents);
  return { rows, text: serializeTableText(rows) };
}

export function parseTableCsv(input: string): TableRows {
  return readTableCsv(input).rows;
}

export async function tableFromCsv(file: File, center: Point): Promise<BoardObject> {
  if (file.size > csvFileByteLimit) throw new Error(t('Choisissez un fichier CSV de 256 Kio maximum.'));
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    throw new Error(t('Impossible de lire le fichier CSV.'));
  }

  const contents = plainText(new Uint8Array(bytes));
  if (contents === undefined) throw new Error(t('Enregistrez le fichier CSV au format UTF-8.'));

  const { rows, text } = readTableCsv(contents);
  return gridObject(rows, text, center);
}

export function tableFromNotes(notes: readonly Pick<BoardObject, 'text' | 'tags'>[], center: Point): BoardObject {
  if (!notes.length || notes.length >= tableCapacity.rows) {
    throw new Error(t('Sélectionnez entre 1 et {count} post-it par grille.', { count: tableCapacity.rows - 1 }));
  }
  const includeTags = notes.some(note => note.tags?.length);
  const rows = [includeTags ? [t('Post-it'), t('Étiquettes')] : [t('Post-it')]];
  for (const note of notes) {
    const row = [note.text ?? ''];
    if (includeTags) row.push(note.tags?.join(' · ') ?? '');
    rows.push(row);
  }
  return gridObject(rows, serializeTableText(rows), center);
}

function gridObject(rows: TableRows, text: string, center: Point): BoardObject {
  const w = Math.max(280, rows[0].length * 112);
  const h = Math.max(185, rows.length * 36);
  return fittedTable({ id: crypto.randomUUID(), type: 'table', x: center.x - w / 2, y: center.y - h / 2, w, h, text });
}
