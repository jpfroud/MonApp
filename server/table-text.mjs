import { phrase, spokenError } from './phrase.mjs';

const tableTextPrefix = 'monapp-table/1\n';

/** Ce qu’accepte aussi une version plus ancienne. Les colonnes typées, les lignes reliées et les vues enregistrées s’y tiennent : leurs tables SQLite et leur relecture l’exigent. */
export const ordinaryTable = Object.freeze({ rows: 24, columns: 10, text: 8192 });
export const tableTextLimit = 64_000;
export const tableRowLimit = 100;
export const tableColumnLimit = 26;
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
    throw spokenError(phrase('Le tableau doit contenir de 1 à {rows} lignes et de 1 à {columns} colonnes.', { rows: tableRowLimit, columns: tableColumnLimit }));
  }
  if (rows.some(row => row.some(cell => cell.length > tableCellLimit))) {
    throw spokenError(phrase('Une cellule dépasse la limite de {max} caractères.', { max: tableCellLimit }));
  }
  const written = `${tableTextPrefix}${JSON.stringify(rows)}`;
  // Une version plus ancienne ne sait pas lire un grand tableau, et refuse d’écrire au-delà de 8 192 caractères : des espaces l’y amènent toujours, pour qu’elle ne l’abîme jamais.
  const text = rows.length > ordinaryTable.rows || rows[0].length > ordinaryTable.columns ? written.padEnd(ordinaryTable.text + 1) : written;
  if (text.length > tableTextLimit) throw spokenError('Le texte total du tableau dépasse la capacité disponible. Raccourcissez quelques cellules.');
  return text;
}

/** Tableau qu’une version plus ancienne ne sait pas relire : tous ont plus de 8 192 caractères. */
export const isLargeTableText = text => typeof text === 'string' && text.length > ordinaryTable.text && text.startsWith(tableTextPrefix);

/** Grand tableau écrit sans ses espaces : une version plus ancienne pourrait l’écraser. */
export function lacksLargeSpaces(text) {
  if (typeof text !== 'string' || !text.startsWith(tableTextPrefix) || isLargeTableText(text)) return false;
  try {
    const rows = JSON.parse(text.slice(tableTextPrefix.length));
    return isTable(rows) && (rows.length > ordinaryTable.rows || rows[0].length > ordinaryTable.columns);
  } catch {
    return false;
  }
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
    throw spokenError('Le contenu structuré de la grille est invalide.');
  }
  if (serializeTableText(rows).length > ordinaryTable.text && !isLargeTableText(text)) throw spokenError('Ce grand tableau vient d’une page à recharger.');
}

function isTable(rows) {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > tableRowLimit || !Array.isArray(rows[0])) return false;
  const columns = rows[0].length;
  return columns > 0 && columns <= tableColumnLimit && rows.every(row =>
    Array.isArray(row) && row.length === columns && row.every(cell => typeof cell === 'string'));
}
