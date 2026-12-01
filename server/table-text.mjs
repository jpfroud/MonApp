const tableTextPrefix = 'monapp-table/1\n';

export const tableTextLimit = 8192;
export const tableRowLimit = 24;
export const tableColumnLimit = 10;
export const tableCellLimit = 1024;

export function parseTableText(text) {
  if (text?.startsWith(tableTextPrefix)) {
    try {
      const rows = JSON.parse(text.slice(tableTextPrefix.length));
      if (isTable(rows)) return rows;
    } catch {
      // Keep the original text readable if pasted or imported data is malformed.
    }
  }
  return text
    ? [[text, '', ''], ['', '', ''], ['', '', '']]
    : [['Nom', 'Statut', 'Responsable'], ['', '', ''], ['', '', '']];
}

export function serializeTableText(rows) {
  if (!isTable(rows)) {
    throw new Error(`Le tableau doit contenir de 1 à ${tableRowLimit} lignes et de 1 à ${tableColumnLimit} colonnes.`);
  }
  if (rows.some(row => row.some(cell => cell.length > tableCellLimit))) {
    throw new Error(`Une cellule dépasse la limite de ${tableCellLimit} caractères.`);
  }
  const text = `${tableTextPrefix}${JSON.stringify(rows)}`;
  if (text.length > tableTextLimit) throw new Error('Le texte total du tableau dépasse la capacité disponible. Raccourcissez quelques cellules.');
  return text;
}

export function isPortableTableText(text) {
  if (typeof text !== 'string' || !text.startsWith(tableTextPrefix)) return true;
  try {
    return serializeTableText(parseTableText(text)) === text;
  } catch {
    return false;
  }
}

export function validateTableEditText(text) {
  if (typeof text !== 'string' || !text.startsWith(tableTextPrefix)) return;
  let rows;
  try {
    rows = JSON.parse(text.slice(tableTextPrefix.length));
  } catch {
    throw new Error('Le contenu structuré de la grille est invalide.');
  }
  serializeTableText(rows);
}

function isTable(rows) {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > tableRowLimit || !Array.isArray(rows[0])) return false;
  const columns = rows[0].length;
  return columns > 0 && columns <= tableColumnLimit && rows.every(row =>
    Array.isArray(row) && row.length === columns && row.every(cell => typeof cell === 'string'));
}
