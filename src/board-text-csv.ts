import { prefixOf } from '../server/former-name.mjs';
import { decodeBoardChart } from '../server/board-chart.mjs';
import { boardDocumentMarkdown, boardDocumentText, decodeBoardDocument } from '../server/board-document.mjs';
import { normalizeObjectLink } from '../server/object-link.mjs';
import { objectBodyFill } from './canvas-object-style.ts';
import type { BoardObject } from './model';
import { parseTableText, tableToCsv, type TableRows } from './table';
import { t } from './i18n/text.ts';

const typeLabels: Record<BoardObject['type'], string> = {
  sticky: t('Post-it'), rect: t('Rectangle'), ellipse: t('Ellipse'), text: t('Texte'), pen: t('Tracé'), line: t('Ligne'),
  arrow: t('Flèche'), frame: t('Zone'), image: t('Image'), connector: t('Connecteur'), card: t('Carte'),
  table: t('Grille'), code: t('Bloc de code'), document: t('Document'), chart: t('Graphique'), video: t('Vidéo'),
};

function hasText(value: string): boolean {
  return value.trim().length > 0;
}

function tabulatedLine(cells: readonly string[]): string {
  return cells.map(cell => /[\t\r\n"]/u.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell).join('\t');
}

function gridText(text: string): string {
  if (!hasText(text)) return '';
  const rows = parseTableText(text);
  // The grid reader keeps its input as the first cell when it falls back to legacy text.
  if (rows[0][0] === text) return prefixOf('table', text.replace('\r\n', '\n')) ? '' : text;
  return rows.some(row => row.some(hasText)) ? rows.map(tabulatedLine).join('\n') : '';
}

function objectText(object: BoardObject): string {
  const text = object.text ?? '';
  switch (object.type) {
    case 'table':
      return gridText(text);
    case 'document': {
      const document = decodeBoardDocument(text);
      return document && hasText(boardDocumentText(document)) ? boardDocumentMarkdown(document) : '';
    }
    case 'chart': {
      const chart = decodeBoardChart(text);
      if (!chart) return '';
      const series = hasText(chart.series) ? chart.series : t('Valeur');
      const heading = hasText(chart.unit) ? `${series} (${chart.unit})` : chart.series;
      return [chart.title, heading, ...chart.rows.map(row => tabulatedLine([row.label, String(row.value)]))]
        .filter(hasText).join('\n');
    }
    default:
      return text;
  }
}

/** Objets qui ont un papier ou un fond ; la couleur d’un trait ou d’une image ne dirait rien ici. */
const painted: ReadonlySet<BoardObject['type']> = new Set(['sticky', 'rect', 'ellipse', 'card', 'frame']);

/** `editors` ajoute la colonne du dernier éditeur, vide pour un objet sans nom connu. */
export function boardTextCsv(objects: readonly BoardObject[], editors?: ReadonlyMap<string, string>): string {
  const rows: TableRows = [[t('Identifiant'), t('Type'), t('Texte'), t('Description'), t('Lien'), t('Étiquettes'), t('Couleur'), t('Largeur'), t('Hauteur'), ...(editors ? [t('Dernier éditeur')] : [])]];
  for (const object of objects) {
    const text = objectText(object);
    const description = object.type === 'card' ? object.cardDescription ?? '' : '';
    const link = normalizeObjectLink(object.linkUrl) ?? '';
    const tags = object.tags?.filter(hasText).join(', ') ?? '';
    if (hasText(text) || hasText(description) || link || tags) {
      rows.push([object.id, typeLabels[object.type], text, description, link, tags, painted.has(object.type) ? objectBodyFill(object) : '', String(object.w), String(object.h), ...(editors ? [editors.get(object.id) ?? ''] : [])]);
    }
  }
  return tableToCsv(rows);
}

export function stickyNotesCsv(objects: readonly BoardObject[], editors?: ReadonlyMap<string, string>): string {
  const rows: TableRows = [[t('Identifiant'), t('Texte'), t('Couleur'), t('Largeur'), t('Hauteur'), t('Lien'), t('Étiquettes'), ...(editors ? [t('Dernier éditeur')] : [])]];
  for (const note of objects) {
    if (note.type !== 'sticky') continue;
    rows.push([note.id, note.text ?? '', objectBodyFill(note), String(note.w), String(note.h),
      normalizeObjectLink(note.linkUrl) ?? '', note.tags?.filter(hasText).join(', ') ?? '', ...(editors ? [editors.get(note.id) ?? ''] : [])]);
  }
  return tableToCsv(rows);
}
