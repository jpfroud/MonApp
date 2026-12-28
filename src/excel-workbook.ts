import { fittedTable } from './table-size.ts';
import { isCalendarDate } from '../server/table-field-data.mjs';
import { serializeTableText, type TableRows } from '../server/table-text.mjs';
import { tableCapacity } from './table-capacity.ts';
import type { BoardObject, Point } from './model';
import { readOfficeArchive, sharedPartLimit } from './office-package-xml';
import { openOfficePackage } from './pptx-package';
import { numberDisplay, shownNumber, type NumberDisplay } from './excel-number-format.ts';
import { t } from './i18n/text.ts';

const excelNamespaces = [
  { xml: 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', relations: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships' },
  { xml: 'http://purl.oclc.org/ooxml/spreadsheetml/main', relations: 'http://purl.oclc.org/ooxml/officeDocument/relationships' },
];
const mimePrefix = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
export const excelSheetLimit = 32;
const excelRowLimit = 1_048_576;
const excelColumnLimit = 16_384;
const dayMillis = 86_400_000;
const cellTypes = new Set(['n', 's', 'b', 'e', 'str', 'd', 'inlineStr']);

type Archive = ReturnType<typeof readOfficeArchive>;
type DateFormat = 'date' | 'time' | 'datetime' | 'elapsed';
type SheetReference = { id: string; name: string; path: string };

type CellFormat = DateFormat | NumberDisplay;

/** `hiddenRows`, `hiddenColumns` : lignes et colonnes remplies mais masquées dans Excel, laissées de côté. */
export interface ExcelWorksheet { name: string; rows: TableRows; text: string; uncachedFormulas: number; hiddenRows: number; hiddenColumns: number }
export interface ExcelWorkbook {
  sheets: ReadonlyArray<Readonly<{ id: string; name: string }>>;
  hiddenSheets: number;
  readSheet(id: string): ExcelWorksheet;
}

function invalid(message = t('La structure du classeur Excel est invalide.')): never {
  throw new Error(message);
}

function children(root: Element, name: string) {
  return [...root.children].filter(element => element.namespaceURI === root.namespaceURI && element.localName === name);
}

function child(root: Element, name: string) {
  const found = children(root, name);
  if (found.length > 1) invalid();
  return found[0];
}

function scalar(node: Element) {
  if (node.childElementCount) invalid();
  return node.textContent ?? '';
}

function integer(value: string | null, max: number, min = 0) {
  if (value === null || !/^\d{1,10}$/u.test(value)) invalid();
  const result = Number(value);
  if (result > max || result < min) invalid();
  return result;
}

function relationship(archive: Archive, source: string, kind: string) {
  const found = [...archive.relationsFor(source).values()].filter(relation => relation.kind === kind);
  if (found.length > 1) invalid();
  return found[0]?.target;
}

function readPart(archive: Archive, path: string, type: string, rootName: string, namespace?: string, limit?: number) {
  if (archive.contentType(path) !== mimePrefix + type + '+xml') invalid(t('Un type de partie Excel est inattendu.'));
  const root = archive.read(path, limit);
  if (root.localName !== rootName || (namespace && root.namespaceURI !== namespace)) invalid();
  return root;
}

function decodeExcelString(value: string) {
  return value.replace(/_x([0-9a-f]{4})_/giu, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
}

function validExcelString(value: string) {
  if (/[\ud800-\udfff]/u.test(value)) invalid(t('Une cellule contient du texte Excel illisible.'));
  return value;
}

function richString(root: Element) {
  const plain = child(root, 't');
  const runs = children(root, 'r');
  if (plain && runs.length) invalid();
  if (plain) return validExcelString(decodeExcelString(scalar(plain)));
  return validExcelString(runs.map(run => {
    const text = child(run, 't');
    if (!text) invalid();
    return decodeExcelString(scalar(text));
  }).join(''));
}

function dateFormat(id: number, custom: string | undefined): DateFormat | undefined {
  if (custom !== undefined) {
    const format = custom.replace(/"(?:[^"]|"")*"|\\.|[_*]./gu, '').split(';', 1)[0].toLowerCase();
    if (/\[(?:h+|m+|s+)\]/u.test(format)) return 'elapsed';
    const tokens = format.replace(/\[[^[\]]*\]/gu, '');
    const hasTime = /[hs]|am\/pm|a\/p/u.test(tokens);
    const hasDate = /[yd]/u.test(tokens) || (!hasTime && /m/u.test(tokens));
    if (hasTime) return hasDate ? 'datetime' : 'time';
    return hasDate ? 'date' : undefined;
  }
  if (id >= 14 && id <= 17) return 'date';
  if (id === 22) return 'datetime';
  if (id === 46) return 'elapsed';
  if ((id >= 18 && id <= 21) || id === 45 || id === 47) return 'time';
}

function readStyles(archive: Archive, path: string | undefined, namespace: string) {
  if (!path) return [];
  const root = readPart(archive, path, 'styles', 'styleSheet', namespace);
  const customFormats = new Map<number, string>();
  const definitions = child(root, 'numFmts');
  for (const format of definitions ? children(definitions, 'numFmt') : []) {
    const id = integer(format.getAttribute('numFmtId'), 0xffffffff);
    const code = format.getAttribute('formatCode');
    if (!code || code.length > 1_024 || customFormats.has(id)) invalid();
    customFormats.set(id, code);
  }
  const formats = child(root, 'cellXfs');
  const known = new Map<number, CellFormat | undefined>();
  return formats ? children(formats, 'xf').map(format => {
    const id = integer(format.getAttribute('numFmtId') ?? '0', 0xffffffff);
    if (!known.has(id)) known.set(id, dateFormat(id, customFormats.get(id)) ?? numberDisplay(id, customFormats.get(id)));
    return known.get(id);
  }) : [];
}

function dateSerial(value: string, format: DateFormat, date1904: boolean) {
  const serial = Number(value);
  if (serial < 0 || serial >= 2_958_466) return value;
  if (format === 'elapsed') {
    const seconds = Math.round(serial * dayMillis / 1_000);
    return [Math.floor(seconds / 3_600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(part => String(part).padStart(2, '0')).join(':');
  }
  const whole = Math.floor(serial);
  const fraction = Math.round((serial - whole) * dayMillis);
  const start = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31);
  const adjusted = !date1904 && whole > 60 ? whole - 1 : whole;
  const iso = new Date(start + adjusted * dayMillis + fraction).toISOString();
  if (iso[0] === '+') return value;
  const date = !date1904 && whole === 60 ? '1900-02-29' : iso.slice(0, 10);
  const time = iso.slice(11, 23).replace(/\.000$/u, '');
  if (format === 'date') return date;
  return format === 'datetime' ? date + 'T' + time : time;
}

function cellValue(cell: Element, shared: (index: number) => string, formats: Array<CellFormat | undefined>, date1904: boolean) {
  const type = cell.getAttribute('t') ?? 'n';
  if (!cellTypes.has(type)) invalid(t('Un type de cellule Excel est inconnu.'));
  const style = integer(cell.getAttribute('s') ?? '0', 0xffffffff);
  if (style >= formats.length && (style !== 0 || formats.length)) invalid(t('Un style de cellule Excel est introuvable.'));
  const formula = child(cell, 'f');
  const value = child(cell, 'v');
  const inline = child(cell, 'is');
  if (type === 'inlineStr') {
    if (value || formula) invalid();
    return { text: inline ? richString(inline) : '', uncached: false };
  }
  if (inline) invalid();
  if (!value) return { text: '', uncached: Boolean(formula) };
  const raw = scalar(value);
  if (!raw && type !== 'str') return { text: '', uncached: Boolean(formula) };
  if (type === 'str') return { text: validExcelString(decodeExcelString(raw)), uncached: false };
  const text = raw.trim();
  if (type === 's') return { text: shared(integer(text, 0xffffffff)), uncached: false };
  if (type === 'b') {
    if (text !== '0' && text !== '1') invalid(t('Une valeur booléenne Excel est invalide.'));
    return { text: text === '1' ? 'TRUE' : 'FALSE', uncached: false };
  }
  if (type === 'e') {
    if (!/^#[A-Z][A-Z\d_/.?!]{0,40}$/u.test(text)) invalid(t('Une valeur d’erreur Excel est invalide.'));
    return { text, uncached: false };
  }
  if (type === 'd') {
    const match = /^(\d{4}-\d{2}-\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)?)?$/u.exec(text);
    if (!match || !isCalendarDate(match[1])) invalid(t('Une date Excel est invalide.'));
    return { text, uncached: false };
  }
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(text) || !Number.isFinite(Number(text))) {
    invalid(t('Une valeur numérique Excel est invalide.'));
  }
  const format = formats[style];
  return { text: !format ? text : typeof format === 'string' ? dateSerial(text, format, date1904) : shownNumber(text, format), uncached: false };
}

function coordinates(ref: string) {
  const match = /^([A-Z]{1,3})([1-9]\d{0,6})$/u.exec(ref);
  if (!match) invalid(t('Une adresse de cellule Excel est invalide.'));
  let column = 0;
  for (const letter of match[1]) column = column * 26 + letter.charCodeAt(0) - 64;
  if (column > excelColumnLimit) invalid();
  return { row: integer(match[2], excelRowLimit, 1), column };
}

const isHidden = (element: Element) => ['1', 'true'].includes(element.getAttribute('hidden') ?? '');

/** Colonnes masquées de la feuille, par plages, dans l’ordre. */
function hiddenColumnRanges(root: Element) {
  const columns = child(root, 'cols');
  return columns ? children(columns, 'col').filter(isHidden).map(column => {
    const first = integer(column.getAttribute('min'), excelColumnLimit, 1);
    return { first, last: integer(column.getAttribute('max'), excelColumnLimit, first) };
  }).sort((left, right) => left.first - right.first) : [];
}

/** Rang d’une colonne parmi celles qu’on voit ; rien si elle est masquée. */
function visibleColumn(column: number, hidden: ReturnType<typeof hiddenColumnRanges>) {
  let skipped = 0, end = 0;
  for (const { first, last } of hidden) {
    if (first > column) break;
    if (last >= column) return undefined;
    skipped += Math.max(0, last - Math.max(first - 1, end));
    end = Math.max(end, last);
  }
  return column - skipped;
}

function readCells(data: Element, hidden: ReturnType<typeof hiddenColumnRanges>, valueOf: (cell: Element) => ReturnType<typeof cellValue>, signal: AbortSignal) {
  const values: Array<{ row: number; column: number; text: string }> = [];
  let firstRow = Infinity, lastRow = 0, firstColumn = Infinity, lastColumn = 0;
  let previousRow = 0, uncachedFormulas = 0, maskedRows = 0, hiddenRows = 0;
  const hiddenColumns = new Set<number>();
  const places = new Map<number, number | undefined>();
  for (const entry of children(data, 'row')) {
    signal.throwIfAborted();
    const cells = children(entry, 'c');
    const rowRef = entry.getAttribute('r');
    const firstRef = cells[0]?.getAttribute('r');
    const row = rowRef !== null ? integer(rowRef, excelRowLimit, 1) : firstRef ? coordinates(firstRef).row : previousRow + 1;
    if (row > excelRowLimit || row <= previousRow) invalid(t('Les lignes de la feuille Excel sont répétées ou désordonnées.'));
    previousRow = row;
    const masked = isHidden(entry);
    if (masked) maskedRows++;
    // Les lignes masquées ne laissent pas de trou : celles d’après remontent.
    const place = row - maskedRows;
    let previousColumn = 0, filled = false;
    for (const cell of cells) {
      const ref = cell.getAttribute('r');
      const address = ref === null ? { row, column: previousColumn + 1 } : coordinates(ref);
      const { column } = address;
      if (address.row !== row || column > excelColumnLimit || column <= previousColumn) {
        invalid(t('Les adresses des cellules Excel sont répétées, incohérentes ou désordonnées.'));
      }
      previousColumn = column;
      const { text, uncached } = valueOf(cell);
      if (!text && !uncached) continue;
      filled = true;
      if (masked) continue;
      if (!places.has(column)) places.set(column, visibleColumn(column, hidden));
      const rank = places.get(column);
      if (rank === undefined) { hiddenColumns.add(column); continue; }
      if (uncached) uncachedFormulas++;
      firstRow = Math.min(place, firstRow); lastRow = place;
      firstColumn = Math.min(rank, firstColumn); lastColumn = Math.max(rank, lastColumn);
      if (lastRow - firstRow >= tableCapacity.rows || lastColumn - firstColumn >= tableCapacity.columns) {
        invalid(t('Une grille accepte au maximum {rows} lignes et {columns} colonnes de la feuille.', { rows: tableCapacity.rows, columns: tableCapacity.columns }));
      }
      values.push({ row: place, column: rank, text });
    }
    if (masked && filled) hiddenRows++;
  }
  if (!values.length && (hiddenRows || hiddenColumns.size)) invalid(t('Tout le contenu de cette feuille est masqué. Affichez ses lignes et ses colonnes dans Excel, puis recommencez.'));
  if (!values.length) invalid(t('La feuille Excel est vide.'));
  const rows = Array.from({ length: lastRow - firstRow + 1 }, () => Array<string>(lastColumn - firstColumn + 1).fill(''));
  for (const { row, column, text } of values) rows[row - firstRow][column - firstColumn] = text;
  return { rows, text: serializeTableText(rows), uncachedFormulas, hiddenRows, hiddenColumns: hiddenColumns.size };
}

export async function openExcelWorkbook(bytes: Uint8Array, signal: AbortSignal): Promise<ExcelWorkbook> {
  signal.throwIfAborted();
  const pkg = await openOfficePackage(bytes, 'Excel');
  signal.throwIfAborted();
  const archive = readOfficeArchive(pkg, {
    label: t('classeur Excel'), relationNamespaces: excelNamespaces.map(item => item.relations),
    activeElements: ['oleObject', 'oleObjects', 'control', 'controls', 'vbaProject', 'webExtension'],
    ignoreExternalRelationships: true,
  });
  const workbookPath = relationship(archive, '', 'officeDocument');
  if (!workbookPath) invalid();
  const workbook = readPart(archive, workbookPath, 'sheet.main', 'workbook');
  const namespace = excelNamespaces.find(item => item.xml === workbook.namespaceURI);
  if (!namespace) invalid();
  const workbookProperties = child(workbook, 'workbookPr');
  const dateSystem = workbookProperties?.getAttribute('date1904');
  if (dateSystem != null && !['0', '1', 'true', 'false'].includes(dateSystem)) invalid();
  const date1904 = dateSystem === '1' || dateSystem === 'true';
  const index = child(workbook, 'sheets');
  if (!index) invalid();
  const entries = children(index, 'sheet');
  if (entries.length > excelSheetLimit) invalid(t('Un classeur accepte jusqu’à {count} feuilles.', { count: excelSheetLimit }));
  const names = new Set<string>();
  const ids = new Set<string>();
  const paths = new Set<string>();
  const sheets: SheetReference[] = [];
  let hiddenSheets = 0;
  const links = archive.relationsFor(workbookPath);
  for (const entry of entries) {
    const id = String(integer(entry.getAttribute('sheetId'), 0xffffffff, 1));
    const name = validExcelString(decodeExcelString(entry.getAttribute('name') ?? ''));
    const folded = name.toLowerCase();
    if (!name.trim() || name.length > 31 || /[\[\]\\/?*:\u0000-\u001f]|^'|'$/u.test(name) || names.has(folded) || ids.has(id)) {
      invalid(t('Un nom ou un identifiant de feuille Excel est invalide ou dupliqué.'));
    }
    const relId = entry.getAttributeNS(namespace.relations, 'id');
    const relation = relId ? links.get(relId) : undefined;
    if (!relation || !['worksheet', 'chartsheet', 'dialogsheet'].includes(relation.kind)) invalid();
    const path = archive.partKey(relation.target);
    if (!archive.names.has(path) || paths.has(path)) invalid();
    const state = entry.getAttribute('state') ?? 'visible';
    if (!['visible', 'hidden', 'veryHidden'].includes(state)) invalid();
    ids.add(id); names.add(folded); paths.add(path);
    if (state === 'visible' && relation.kind === 'worksheet') {
      sheets.push({ id, name, path: relation.target });
    } else if (relation.kind === 'worksheet') hiddenSheets++;
  }
  if (!sheets.length) invalid(t('Ce classeur Excel ne contient aucune feuille de calcul visible.'));

  let sharedStrings: string[] | undefined;
  let formats: Array<CellFormat | undefined> | undefined;
  function shared(index: number) {
    if (!sharedStrings) {
      const path = relationship(archive, workbookPath, 'sharedStrings');
      if (!path) invalid(t('Les chaînes partagées du classeur Excel sont manquantes.'));
      const root = readPart(archive, path, 'sharedStrings', 'sst', namespace!.xml, sharedPartLimit);
      sharedStrings = children(root, 'si').map(richString);
    }
    if (index >= sharedStrings.length) invalid(t('Une chaîne partagée de la feuille Excel est introuvable.'));
    return sharedStrings[index];
  }
  return {
    sheets: sheets.map(({ id, name }) => ({ id, name })),
    hiddenSheets,
    readSheet(id) {
      signal.throwIfAborted();
      const sheet = sheets.find(item => item.id === id);
      if (!sheet) invalid(t('Cette feuille de calcul Excel est indisponible.'));
      const root = readPart(archive, sheet.path, 'worksheet', 'worksheet', namespace.xml);
      const data = child(root, 'sheetData');
      if (!data) invalid();
      formats ??= readStyles(archive, relationship(archive, workbookPath, 'styles'), namespace.xml);
      const layout = formats;
      return { name: sheet.name, ...readCells(data, hiddenColumnRanges(root), cell => cellValue(cell, shared, layout, date1904), signal) };
    },
  };
}

export function excelWorksheetToTable(worksheet: ExcelWorksheet, center: Point): BoardObject {
  const w = Math.max(280, worksheet.rows[0].length * 112);
  const h = Math.max(185, worksheet.rows.length * 36);
  return fittedTable({ id: crypto.randomUUID(), type: 'table', x: center.x - w / 2, y: center.y - h / 2, w, h, text: worksheet.text });
}
