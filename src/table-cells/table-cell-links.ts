import { splitWebAddresses } from '../links/web-address.ts';
import type { BoardObject } from '../model';
import { normalizeBoardRichTextLines } from '../board-rich-text-layout.ts';
import { layoutTable } from '../table-style.ts';
import { t } from '../i18n/text.ts';
import { readBoardRichTextLinks, type BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { tableWordsOf } from './table-words.ts';

/** Adresse web écrite dans une cellule ; `start` et `end` sont ses places dans le texte de la cellule. */
export interface CellLink { start: number; end: number; href: string; label: string }

export const cellLinkInk = '#2349b8';
const none: readonly CellLink[] = [];
const known = new Map<string, readonly CellLink[]>();

/** Lu à chaque image peinte : les textes déjà découpés sont gardés. */
export function cellLinks(raw: string): readonly CellLink[] {
  if (!raw.includes('://')) return none;
  const found = known.get(raw);
  if (found) return found;
  const links: CellLink[] = [];
  let start = 0;
  for (const { text, href } of splitWebAddresses(normalizeBoardRichTextLines(raw))) {
    if (href) links.push({ start, end: start + text.length, href, label: text });
    start += text.length;
  }
  if (known.size >= 500) known.clear();
  known.set(raw, links);
  return links;
}

export interface LinePart { text: string; link?: CellLink }

/** Découpe les lignes peintes d’une cellule autour de ses liens ; un lien coupé en deux lignes donne deux parts. */
export function linkedLines(raw: string, lines: readonly string[], links: readonly CellLink[]): LinePart[][] {
  const text = normalizeBoardRichTextLines(raw);
  let cursor = 0;
  return lines.map(line => {
    // Seuls des blancs séparent la fin d’une ligne du début de la suivante.
    const start = line ? text.indexOf(line, cursor) : cursor;
    if (start < 0) return [{ text: line }];
    const end = start + line.length;
    cursor = end;
    const parts: LinePart[] = [];
    let at = start;
    for (const link of links) {
      const from = Math.max(at, link.start), to = Math.min(end, link.end);
      if (to <= from) continue;
      if (from > at) parts.push({ text: text.slice(at, from) });
      parts.push({ text: text.slice(from, to), link });
      at = to;
    }
    if (at < end || !parts.length) parts.push({ text: text.slice(at, end) });
    return parts;
  });
}

/** Une adresse écrite, ou un mot qui en porte une ; mis en forme, un texte n’ouvre que les liens de ses mots. */
const linksOf = (text: string, format?: BoardLabelTextFormat) => format && format.label.basis === normalizeBoardRichTextLines(text) ? readBoardRichTextLinks(text, format) : cellLinks(text);

/** Tous les liens visibles d’un tableau, dans l’ordre de lecture. */
export function tableCellLinks(table: BoardObject) {
  const words = tableWordsOf(table.id);
  if (!table.text?.includes('://') && !words?.size) return [];
  return layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h }).cells.flatMap(({ row, column, text }) => linksOf(text, words?.get(`${row}:${column}`)).map(link => ({ ...link,
    key: `${row}:${column}:${link.start}`, context: t('Ligne {row}, colonne {column}', { row: row + 1, column: column + 1 }) })));
}
