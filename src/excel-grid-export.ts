import { strToU8, zipSync } from 'fflate';
import type { TableFieldLayout } from '../server/table-field-data.mjs';
import { tableColumnLimit, tableRowLimit, type TableRows } from '../server/table-text.mjs';
import { numericCell } from './table.ts';
import { parseCalendarDay } from './timeline.ts';
import { t } from './i18n/text.ts';

export const gridWorkbookMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const opc = 'http://schemas.openxmlformats.org/package/2006';
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const excelEpoch = parseCalendarDay('1899-12-31')!;
const firstExcelDay = parseCalendarDay('1900-01-01')!;
const march1900 = parseCalendarDay('1900-03-01')!;
const excelMinimumPositive = 2.2250738585072014e-308;
const excelCellLengthLimit = 32_767;

function relationship(id: number, kind: string, target: string) {
  return `<Relationship Id="rId${id}" Type="${office}/${kind}" Target="${target}"/>`;
}

const relationsRoot = (body: string) => `<Relationships xmlns="${opc}/relationships">${body}</Relationships>`;
const fixedParts = {
  '[Content_Types].xml': `<Types xmlns="${opc}/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="${gridWorkbookMime}.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`,
  '_rels/.rels': relationsRoot(relationship(1, 'officeDocument', 'xl/workbook.xml')),
  'xl/workbook.xml': `<workbook xmlns="${spreadsheet}" xmlns:r="${office}"><sheets>
  <sheet name="${t('Grille')}" sheetId="1" r:id="rId1"/>
</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': relationsRoot(relationship(1, 'worksheet', 'worksheets/sheet1.xml') + relationship(2, 'styles', 'styles.xml')),
  'xl/styles.xml': `<styleSheet xmlns="${spreadsheet}">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts>
  <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`,
};

function inlineText(value: string) {
  if (value.length > excelCellLengthLimit || /[\ud800-\udfff]/u.test(value)) {
    throw new Error(t('Une cellule contient du texte trop long ou illisible pour Excel.'));
  }
  // SpreadsheetML interprets _xHHHH_ sequences, and XML normalizes unescaped carriage returns.
  return value.replace(/_(?=x[0-9a-f]{4}_)/giu, '_x005F_')
    .replace(/[\u0000-\u0008\u000b-\u001f\ufffe\uffff]/gu, char => `_x${char.charCodeAt(0).toString(16).padStart(4, '0')}_`)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function excelNumber(value: string) {
  const number = numericCell(value);
  if (!number) return null;
  const { sign, integer, fraction } = number;
  const significant = (integer + fraction).replace(/^0+|0+$/gu, '');
  if (significant.length > 15) return null;
  const result = (sign < 0 ? '-' : '') + (integer || '0') + (fraction ? '.' + fraction : '');
  const absolute = Math.abs(Number(result));
  return Number.isFinite(absolute) && (sign === 0 || absolute >= excelMinimumPositive) ? result : null;
}

function excelDay(value: string) {
  const day = parseCalendarDay(value.trim());
  if (day === null || day < firstExcelDay) return null;
  // Excel reserves serial 60 for the nonexistent February 29, 1900.
  return day - excelEpoch + (day >= march1900 ? 1 : 0);
}

function worksheet(rows: TableRows, fields: TableFieldLayout) {
  const columns = rows[0]?.length ?? 0;
  if (!columns || columns > tableColumnLimit || !rows.length || rows.length > tableRowLimit
    || rows.some(row => row.length !== columns) || fields && fields.length !== columns) {
    throw new Error(t('La structure de la grille ne permet pas l’export Excel.'));
  }
  const last = String.fromCharCode(64 + columns) + rows.length;
  const range = last === 'A1' ? last : 'A1:' + last;
  const body = rows.map((row, index) => {
    const rowNumber = index + 1;
    const cells = row.map((value, column) => {
      const address = String.fromCharCode(65 + column) + rowNumber;
      const kind = index === 0 ? 'text' : fields?.[column]?.kind;
      if (kind === 'decimal') {
        const number = excelNumber(value);
        if (number !== null) return `<c r="${address}"><v>${number}</v></c>`;
      }
      if (kind === 'date') {
        const date = excelDay(value);
        if (date !== null) return `<c r="${address}" s="1"><v>${date}</v></c>`;
      }
      return `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${inlineText(value)}</t></is></c>`;
    });
    return `<row r="${rowNumber}">${cells.join('')}</row>`;
  });
  return `<worksheet xmlns="${spreadsheet}"><dimension ref="${range}"/><sheetData>${body.join('')}</sheetData></worksheet>`;
}

export function gridToXlsx(rows: TableRows, fields: TableFieldLayout) {
  const parts = { ...fixedParts, 'xl/worksheets/sheet1.xml': worksheet(rows, fields) };
  const files = Object.fromEntries(Object.entries(parts).map(([name, body]) => [name, strToU8(xml + body)]));
  return zipSync(files, { level: 1, mtime: new Date(2020, 0, 1) });
}
