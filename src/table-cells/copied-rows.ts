import type { TableRows } from '../../server/table-text.mjs';

const separator = /[\t\r\n]/u;

/**
 * Lit une plage copiée d’un tableur. À la différence d’un fichier CSV, un guillemet n’y est un délimiteur que s’il entoure une cellule
 * qui en a besoin : les tableurs copient « Écran 24" » et « "oui" » tels quels.
 */
export function readCopiedRows(text: string): TableRows {
  const rows: TableRows = [];
  let row: string[] = [];
  let index = 0;
  while (index < text.length || row.length) {
    const enclosed = text[index] === '"' ? enclosedCell(text, index) : undefined;
    let end = enclosed?.end ?? index;
    if (!enclosed) while (end < text.length && !separator.test(text[end])) end += 1;
    row.push(enclosed ? enclosed.value : text.slice(index, end));
    if (text[end] === '\t') { index = end + 1; continue; }
    rows.push(row);
    row = [];
    index = end + (text.startsWith('\r\n', end) ? 2 : 1);
  }
  return rows;
}

function enclosedCell(text: string, start: number) {
  let value = '';
  for (let index = start + 1; index < text.length; index += 1) {
    if (text[index] !== '"') value += text[index];
    else if (text[index + 1] === '"') { value += '"'; index += 1; }
    else {
      const end = index + 1;
      return (end === text.length || separator.test(text[end])) && /[\t\r\n"]/u.test(value) ? { value, end } : undefined;
    }
  }
  return undefined;
}
