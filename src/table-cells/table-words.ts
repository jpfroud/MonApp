import { boardRichTextLimits, normalizeBoardTextFormat, readBoardRichTextLinks, type BoardCellTextFormat, type BoardLabelTextFormat, type BoardRichTextRun } from '../../server/board-rich-text.mjs';
import { placeWords, readTableExtras, textHash, type TableExtraWords } from '../../server/table-extras.mjs';
import { tableCellLimit, tableColumnLimit, tableRowLimit } from '../../server/table-text.mjs';
import type { Point } from '../model';
import { rebaseBoardRichTextDraft } from '../board-rich-text-draft.ts';
import { normalizeBoardRichTextLines } from '../board-rich-text-layout.ts';
import { splitWebAddresses } from '../links/web-address.ts';
import type { TableLayouts } from '../table-layouts';
import type { CellTextStep } from './cell-word-formats';

// Les mots mis en forme se rangent dans `points`, avec les autres réglages de la 1.0.6 (server/table-extras.mjs). Ils suivent donc le tableau
// partout : annuler, copie, bibliothèque, version, visiteur, archive. Chaque cellule porte l’empreinte du texte mis en forme : changé par une
// page qui ne connaît pas ces mots, il redevient ordinaire au lieu d’être peint de travers.

export interface CellWords { hash: string; runs: readonly BoardRichTextRun[] }
/** Par `ligne:colonne`. */
export type StyledWords = ReadonlyMap<string, CellWords>;
/** Mots mis en forme d’un tableau, prêts à peindre, par `ligne:colonne`. */
export type TableWords = ReadonlyMap<string, BoardLabelTextFormat>;
type Rows = readonly (readonly string[])[];

export { textHash };

const marks = ['bold', 'italic', 'underline', 'strikethrough'] as const, families = ['sans', 'serif', 'mono'] as const;

export function readStyledWords(found: readonly TableExtraWords[] | undefined): StyledWords | undefined {
  const words = new Map<string, CellWords>();
  for (const [row, column, hash, runs] of found ?? []) {
    if (!Number.isInteger(row) || row < 0 || row >= tableRowLimit || !Number.isInteger(column) || column < 0 || column >= tableColumnLimit || typeof hash !== 'string' || hash.length > 7 || !Array.isArray(runs)) continue;
    const read = runs.slice(0, boardRichTextLimits.runs).flatMap((run): BoardRichTextRun[] => {
      if (!Array.isArray(run)) return [];
      const [start, end, flags, color, link] = run as [number, number, number, unknown, unknown];
      if (![start, end, flags].every(Number.isInteger) || start < 0 || end > tableCellLimit) return [];
      const family = families[(flags >> 8 & 3) - 1];
      return [{ start, end, ...Object.fromEntries(marks.flatMap((mark, index) => flags >> index * 2 & 1 ? [[mark, Boolean(flags >> index * 2 + 1 & 1)]] : [])),
        ...(family && { family }), ...(typeof color === 'string' && color && { color }), ...(typeof link === 'string' && link && { link }) }];
    });
    if (read.length) words.set(`${row}:${column}`, { hash, runs: read });
  }
  return words.size ? words : undefined;
}

export const writeStyledWords = (words: StyledWords | undefined): TableExtraWords[] => [...words ?? []].map(([place, { hash, runs }]) => {
  const [row, column] = place.split(':').map(Number);
  return [row, column, hash, runs.map(({ start, end, color, link, family, ...run }) => {
    const flags = marks.reduce((all, mark, index) => run[mark] === undefined ? all : all | 1 << index * 2 | Number(run[mark]) << index * 2 + 1, 0) | families.indexOf(family!) + 1 << 8;
    return link ? [start, end, flags, color ?? '', link] : color ? [start, end, flags, color] : [start, end, flags];
  })];
});

/** Mots de ce texte ; `undefined` s’ils ne lui conviennent pas. Un lien douteux ou une place impossible les écarte. */
function labelOf(text: string, { runs }: CellWords): BoardLabelTextFormat | undefined {
  try { return normalizeBoardTextFormat({ version: 1, label: { basis: text, runs: [...runs] } }, { kind: 'label', text }) ?? undefined; }
  catch { return; }
}

/** Place de chaque cellule en mots : là où elle a été notée, sinon la seule de sa colonne qui porte encore ce texte (une ligne ajoutée par une page plus ancienne). */
export function placeStyledWords(rows: Rows, words: StyledWords | undefined): StyledWords | undefined {
  if (!words) return;
  const noted = [...words].map(([place, entry]) => { const [row, column] = place.split(':').map(Number); return [row, column, entry.hash, entry] as const; });
  const placed = new Map(placeWords(noted, rows).map(([row, column, , entry]) => [`${row}:${column}`, entry]));
  return placed.size ? placed : undefined;
}

export const wordsLabel = (text: string, entry: CellWords | undefined) => entry && textHash(text) === entry.hash ? labelOf(text, entry) : undefined;

/** Une adresse écrite reste un lien à côté d’un mot mis en forme. En une passe : une cellule peut porter une centaine d’adresses. */
export function withWrittenLinks(text: string, format: BoardLabelTextFormat): BoardLabelTextFormat {
  if (!text.includes('://')) return format;
  const known = readBoardRichTextLinks(text, format), links: { start: number; end: number; link: string }[] = [];
  let at = 0;
  for (const { text: part, href } of splitWebAddresses(text)) {
    const start = at, end = at += part.length;
    if (href && !known.some(link => link.start < end && start < link.end)) links.push({ start, end, link: href });
  }
  // Un texte mis en forme porte 32 liens au plus : les premiers restent.
  links.splice(Math.max(0, boardRichTextLimits.links - known.length));
  if (!links.length) return format;
  const runs = [...format.label.runs ?? []], cuts = [...new Set([...runs, ...links].flatMap(({ start, end }) => [start, end]))].sort((one, other) => one - other);
  let run = 0, link = 0;
  const parts = cuts.slice(1).flatMap((end, index): BoardRichTextRun[] => {
    const start = cuts[index];
    while (runs[run] && runs[run].end <= start) run++;
    while (links[link] && links[link].end <= start) link++;
    const inside = runs[run]?.start <= start ? runs[run] : undefined, address = links[link]?.start <= start ? links[link].link : undefined;
    return inside || address ? [{ ...inside, start, end, ...(address && { link: address }) }] : [];
  });
  // Trop de plages pour ce que la peinture accepte : les mots mis en forme passent avant les adresses.
  try { return normalizeBoardTextFormat({ version: 1, label: { ...format.label, runs: parts } }, { kind: 'label', text }) ?? format; } catch { return format; }
}

/** Remplace les mots d’une cellule ; `null` les retire. */
export function setCellWords(words: StyledWords | undefined, place: string, text: string, format: BoardLabelTextFormat | null): StyledWords | undefined {
  const next = new Map(words);
  if (format?.label.runs?.length) next.set(place, { hash: textHash(text), runs: format.label.runs });
  else next.delete(place);
  return next.size ? next : undefined;
}

/**
 * Fait suivre les mots quand des textes changent. `words` est déjà dans l’ordre d’arrivée des lignes et des colonnes ; `before` rend le texte
 * qu’avait une cellule d’arrivée, `steps` les corrections faites dedans.
 */
export function followStyledWords(words: StyledWords | undefined, rows: Rows, before: (row: number, column: number) => string | undefined, steps?: (row: number, column: number) => readonly CellTextStep[] | undefined): StyledWords | undefined {
  if (!words) return;
  let changed = false;
  const next = new Map<string, CellWords>();
  for (const [place, entry] of words) {
    const [row, column] = place.split(':').map(Number), text = rows[row]?.[column] ?? '', old = before(row, column);
    if (textHash(text) === entry.hash || old === undefined || textHash(old) !== entry.hash) { next.set(place, entry); continue; }
    changed = true;
    let format: BoardLabelTextFormat | null = labelOf(old, entry) ?? null, current = old;
    const made = steps?.(row, column);
    for (const step of made?.at(-1)?.text === text ? made : [{ text, hint: undefined }]) {
      const rebased = rebaseBoardRichTextDraft(current, step.text, format, step.hint);
      format = rebased.ok ? rebased.format : null;
      current = step.text;
    }
    if (text && format?.label.runs?.length) next.set(place, { hash: textHash(text), runs: format.label.runs });
  }
  return changed ? next.size ? next : undefined : words;
}

/** Mots des tableaux dont le type des colonnes est réglé dans les propriétés : le serveur les garde à part et désigne leurs cellules par identifiants. */
export function placeTableWords(formats: ReadonlyMap<string, BoardCellTextFormat> | undefined, layouts: TableLayouts | undefined): ReadonlyMap<string, TableWords> {
  if (!formats?.size || !layouts) return new Map();
  return new Map([...formats].flatMap(([id, { cells }]) => {
    const layout = layouts.get(id);
    if (!layout?.rowLayout) return [];
    const rows = new Map(layout.rowLayout.ids.map((row, index) => [row, index + 1])), columns = new Map(layout.fields.map((field, index) => [field.id, index]));
    return [[id, new Map(cells.flatMap(({ rowId, columnId, format }) => {
      const row = rows.get(rowId), column = columns.get(columnId);
      return row === undefined || column === undefined ? [] : [[`${row}:${column}`, withWrittenLinks(format.basis, { version: 1 as const, label: format })] as const];
    }))] as const];
  }));
}

/** Mots à montrer dans une cellule : ceux des propriétés d’abord, puis ceux du tableau. Un format dont le texte a changé ne s’applique pas. */
export function shownWords(server: TableWords | undefined, { row, column, text, shown = text, words }: { row: number; column: number; text: string; shown?: string; words?: BoardLabelTextFormat }) {
  // Une date se montre autrement qu’elle s’écrit : ces mots n’y ont plus leur place.
  if (shown !== text) return undefined;
  const kept = server?.get(`${row}:${column}`);
  return kept && kept.label.basis === normalizeBoardRichTextLines(text) ? kept : words;
}

/** Mots rangés dans les `points` d’un tableau, pour ce contenu. */
export function pointWords(rows: Rows, points: readonly Point[] | undefined): TableWords {
  const words = placeStyledWords(rows, readStyledWords(readTableExtras(points).extras?.w));
  return new Map([...words ?? []].flatMap(([place, entry]) => {
    const [row, column] = place.split(':').map(Number), label = wordsLabel(rows[row][column], entry);
    return label ? [[place, withWrittenLinks(rows[row][column], label)] as const] : [];
  }));
}

/** Mots des cellules qu’une fusion réunit, à leur place dans le texte joint : chaque texte non vide y occupe une ligne. Rend `null` quand il y en a trop pour une cellule. */
export function mergedCellWords(words: StyledWords | undefined, cells: readonly { place: string; text: string }[]): StyledWords | undefined | null {
  if (!words || !cells.some(({ place }) => words.has(place))) return words;
  const next = new Map(words), runs: BoardRichTextRun[] = [];
  let offset = 0;
  for (const { place, text } of cells) {
    next.delete(place);
    if (!text.trim()) continue;
    const entry = words.get(place);
    if (entry && textHash(text) === entry.hash) runs.push(...entry.runs.map(run => ({ ...run, start: run.start + offset, end: run.end + offset })));
    offset += text.length + 1;
  }
  if (runs.length > boardRichTextLimits.runs) return null;
  if (runs.length) next.set(cells[0].place, { hash: textHash(cells.map(({ text }) => text).filter(text => text.trim()).join('\n')), runs });
  return next.size ? next : undefined;
}
