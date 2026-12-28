import { strToU8, zipSync } from 'fflate';

const packageMime = 'http://schemas.openxmlformats.org/package/2006';
const defaultXml = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const strictXml = 'http://purl.oclc.org/ooxml/spreadsheetml/main';
const defaultRelations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const strictRelations = 'http://purl.oclc.org/ooxml/officeDocument/relationships';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';

const escapeXml = value => String(value).replace(/[&<>"']/gu, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;' })[character]);

export function syntheticXlsx({ sheets, shared, styles, date1904 = false, strict = false, overrides = {}, level = 6 } = {}) {
  const spreadsheet = strict ? strictXml : defaultXml;
  const relations = strict ? strictRelations : defaultRelations;
  const entries = {};
  const contentTypes = [];
  const workbookRelations = [];
  const sheetsXml = [];
  const rel = (id, type, target) => '<Relationship Id="' + id + '" Type="' + relations + '/' + type + '" Target="' + target + '"/>';
  const relationships = body => '<Relationships xmlns="' + packageMime + '/relationships">' + body + '</Relationships>';
  function part(path, content, body) {
    entries[path] = body;
    contentTypes.push('<Override PartName="/' + path + '" ContentType="' + mime + content + '+xml"/>');
  }
  for (const [index, sheet] of sheets.entries()) {
    const position = index + 1;
    const id = 'rId' + position;
    const kind = sheet.kind ?? 'worksheet';
    const directory = kind === 'worksheet' ? 'worksheets' : 'chartsheets';
    const path = directory + '/sheet' + position + '.xml';
    sheetsXml.push('<sheet name="' + escapeXml(sheet.name) + '" sheetId="' + (sheet.id ?? position) + '" r:id="' + id + '"'
      + (sheet.state ? ' state="' + sheet.state + '"' : '') + '/>');
    workbookRelations.push(rel(id, kind, path));
    const body = kind === 'worksheet' ? (sheet.cols ? '<cols>' + sheet.cols + '</cols>' : '') + '<sheetData>' + (sheet.rows ?? '') + '</sheetData>' : '';
    part('xl/' + path, kind, '<' + kind + ' xmlns="' + spreadsheet + '">' + body + '</' + kind + '>');
  }
  if (shared !== undefined) {
    part('xl/sharedStrings.xml', 'sharedStrings', '<sst xmlns="' + spreadsheet + '">' + shared + '</sst>');
    workbookRelations.push(rel('rShared', 'sharedStrings', 'sharedStrings.xml'));
  }
  if (styles !== undefined) {
    part('xl/styles.xml', 'styles', '<styleSheet xmlns="' + spreadsheet + '">' + styles + '</styleSheet>');
    workbookRelations.push(rel('rStyles', 'styles', 'styles.xml'));
  }
  part('xl/workbook.xml', 'sheet.main', '<workbook xmlns="' + spreadsheet + '" xmlns:r="' + relations + '">'
    + (date1904 ? '<workbookPr date1904="1"/>' : '') + '<sheets>' + sheetsXml.join('') + '</sheets></workbook>');
  entries['[Content_Types].xml'] = '<Types xmlns="' + packageMime + '/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>' + contentTypes.join('') + '</Types>';
  entries['_rels/.rels'] = relationships(rel('rMain', 'officeDocument', 'xl/workbook.xml'));
  entries['xl/_rels/workbook.xml.rels'] = relationships(workbookRelations.join(''));
  Object.assign(entries, overrides);
  return zipSync(Object.fromEntries(Object.entries(entries).flatMap(([name, value]) =>
    value === null ? [] : [[name, typeof value === 'string' ? strToU8(value) : value]])), { level });
}
