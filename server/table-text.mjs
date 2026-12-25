import { prefixOf, writtenPrefix } from './former-name.mjs';
import { phrase, spokenError } from './phrase.mjs';

/** Ce qu’accepte aussi une version plus ancienne. Les colonnes typées, les lignes reliées et les vues enregistrées s’y tiennent : leurs tables SQLite et leur relecture l’exigent. */
export const ordinaryTable = Object.freeze({ rows: 24, columns: 10, text: 8192 });
export const tableTextLimit = 64_000;
export const tableRowLimit = 100;
export const tableColumnLimit = 26;
export const tableCellLimit = 1024;

export function parseTableText(text) {
  const prefix = prefixOf('table', text);
  if (prefix) {
    try {
      const rows = JSON.parse(text.slice(prefix.length));
      if (isTable(rows)) return rows;
    } catch {
      // Keep the original text readable if pasted or imported data is malformed.
    }
  }
  return text
    ? [[text, '', ''], ['', '', ''], ['', '', '']]
    : [['Nom', 'Statut', 'Responsable'], ['', '', ''], ['', '', '']];
}

/** `like` : un texte déjà enregistré dont garder le début, ancien ou nouveau, pour lui comparer le résultat. */
export function serializeTableText(rows, like) {
  if (!isTable(rows)) {
    throw spokenError(phrase('Le tableau doit contenir de 1 à {rows} lignes et de 1 à {columns} colonnes.', { rows: tableRowLimit, columns: tableColumnLimit }));
  }
  if (rows.some(row => row.some(cell => cell.length > tableCellLimit))) {
    throw spokenError(phrase('Une cellule dépasse la limite de {max} caractères.', { max: tableCellLimit }));
  }
  const written = `${prefixOf('table', like) ?? writtenPrefix('table')}${JSON.stringify(rows)}`;
  // Une version plus ancienne ne sait pas lire un grand tableau, et refuse d’écrire au-delà de 8 192 caractères : des espaces l’y amènent toujours, pour qu’elle ne l’abîme jamais.
  const text = rows.length > ordinaryTable.rows || rows[0].length > ordinaryTable.columns ? written.padEnd(ordinaryTable.text + 1) : written;
  if (text.length > tableTextLimit) throw spokenError('Le texte total du tableau dépasse la capacité disponible. Raccourcissez quelques cellules.');
  return text;
}

/** Tableau qu’une version plus ancienne ne sait pas relire : tous ont plus de 8 192 caractères. */
export const isLargeTableText = text => typeof text === 'string' && text.length > ordinaryTable.text && Boolean(prefixOf('table', text));

/** Grand tableau écrit sans ses espaces : une version plus ancienne pourrait l’écraser. */
export function lacksLargeSpaces(text) {
  const prefix = prefixOf('table', text);
  if (!prefix || isLargeTableText(text)) return false;
  try {
    const rows = JSON.parse(text.slice(prefix.length));
    return isTable(rows) && (rows.length > ordinaryTable.rows || rows[0].length > ordinaryTable.columns);
  } catch {
    return false;
  }
}

export function isPortableTableText(text) {
  if (!prefixOf('table', text)) return true;
  try {
    return serializeTableText(parseTableText(text), text) === text;
  } catch {
    return false;
  }
}

export function validateTableEditText(text) {
  const prefix = prefixOf('table', text);
  if (!prefix) return;
  let rows;
  try {
    rows = JSON.parse(text.slice(prefix.length));
  } catch {
    throw spokenError('Le contenu structuré de la grille est invalide.');
  }
  if (serializeTableText(rows, text).length > ordinaryTable.text && !isLargeTableText(text)) throw spokenError('Ce grand tableau vient d’une page à recharger.');
}

function isTable(rows) {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > tableRowLimit || !Array.isArray(rows[0])) return false;
  const columns = rows[0].length;
  return columns > 0 && columns <= tableColumnLimit && rows.every(row =>
    Array.isArray(row) && row.length === columns && row.every(cell => typeof cell === 'string'));
}
