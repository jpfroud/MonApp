import type { BoardObject, Point } from './model';
import { linkCardRows, withoutSecretLinks } from './links/link-card.ts';
import { addressEnd, pastedWebAddress } from './links/web-address.ts';
import { kilobytes, pasteSize, pasteWarning } from './paste-size.ts';
import { stickyBatchLimits, stickyBatchPlacement, stickyCellBatchPlacement } from './sticky-batch.ts';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { styledNote, styledParagraph, styledPiece, type StyledLine, type StyledPiece, type StyledSupport, type StyledText } from './styled-paste.ts';
import { stickyCellLayoutFromRows, stickyCellLimits, type StickyCellIssue, type StickyCellLayout } from './sticky-cell-batch.ts';
import { readCopiedRows } from './table-cells/copied-rows.ts';
import { readDelimitedRows, serializeTableText } from './table.ts';
import { tableCapacity } from './table-capacity.ts';
import { fittedTable } from './table-size.ts';
import { pastedDynamicPoints } from './dynamic-table/dynamic-table.ts';
import { frameContentTop } from '../server/frame-appearance.mjs';
import { objectTextLimit } from './text-edit-merge.ts';
import { locale, t } from './i18n/text.ts';

type Frame = Pick<BoardObject, 'id' | 'x' | 'y' | 'w' | 'h'>;
type ExternalPasteTable = { kind: 'table'; text: string; rows: number; columns: number;
  /** Posé en tableau dynamique. */
  dynamic?: boolean;
  /** La même grille quand la première ligne collée n’est pas un en-tête ; absente si la ligne ajoutée ne tient plus. */
  unheaded?: { text: string; rows: number } };
export type ExternalPasteMode = ExternalPasteTable
  | { kind: 'link-cards'; links: readonly string[] }
  | { kind: 'cell-notes'; layout: StickyCellLayout }
  | { kind: 'row-notes'; texts: readonly string[]; styles?: readonly StyledPiece[] }
  | { kind: 'paragraphs'; texts: readonly string[]; styles?: readonly StyledPiece[];
    /** Plus de paragraphes que d’objets possibles : chaque texte en réunit plusieurs. */
    grouped?: true }
  | { kind: 'block'; text: string; styles?: readonly StyledPiece[] };
export type ExternalPasteKind = ExternalPasteMode['kind'];

/** Un format que ce texte dépasse reste annoncé avec sa raison, pour que le choix garde la même forme à chaque collage. */
type ExternalPasteRefusal = { kind: ExternalPasteKind; reason: string };
export type ExternalBoardPaste = { modes: ExternalPasteMode[]; refused: ExternalPasteRefusal[]; preview: string;
  /** Avertissement sur un collage volumineux. */
  notice?: string };

const lineBreak = /\r\n|[\r\n\u2028\u2029]/u;
const lineEnds = new Set('\r\n\u2028\u2029');
const maxCaption = 120;

export const spreadsheetHtmlLimit = 1024 * 1024;

function hasSpreadsheetMarker(tag: string, attrs: Map<string, string>) {
  switch (tag) {
    case 'html':
    case 'table': return attrs.get('xmlns:x') === 'urn:schemas-microsoft-com:office:excel';
    case 'meta': return attrs.get('name') === 'generator' && /^microsoft excel(?:\s|$)/u.test(attrs.get('content') ?? '');
    case 'col': return /(?:^|;)\s*mso-width-alt\s*:/u.test(attrs.get('style') ?? '');
    case 'td': return attrs.has('x:num') || attrs.get('data-sheets-value')?.startsWith('{')
      || /(?:^|;)\s*mso-number-format\s*:/u.test(attrs.get('style') ?? '');
    default: return false;
  }
}

// Treat HTML only as a bounded format hint. Parsing it into a DOM could fetch embedded resources.
function spreadsheetShape(html: string) {
  if (!html || html.length > spreadsheetHtmlLimit) return;
  const source = html.toLowerCase();
  const tags = /<(?:!--|(\/?)(html|meta|style|script|table|col|tr|th|td)(?=[\s>])([^<>]*)>)/gu;
  const layout: string[] = [];
  let spreadsheet = false;
  let merged = false;
  for (let tag; (tag = tags.exec(source));) {
    const [token, closing, name, attributes] = tag;
    if (token === '<!--' || name === 'style' || name === 'script') {
      const end = token === '<!--' ? '-->' : '</' + name + '>';
      const index = source.indexOf(end, tags.lastIndex);
      if (index < 0) return;
      tags.lastIndex = index + end.length;
      continue;
    }
    if (name === 'table' || name === 'tr' || name === 'td' || name === 'th') layout.push(closing + name);
    if (closing) continue;
    const attrs = new Map<string, string>();
    for (const attr of attributes.matchAll(/\s([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/gu)) {
      attrs.set(attr[1], attr[2] ?? attr[3] ?? attr[4] ?? '');
    }
    spreadsheet ||= hasSpreadsheetMarker(name, attrs);
    if (name === 'td' && ['colspan', 'rowspan'].some(key => attrs.has(key) && attrs.get(key) !== '1')) merged = true;
  }
  if (!spreadsheet || !layout.includes('td') || layout[0] !== 'table' || layout.at(-1) !== '/table') return;
  return !merged && layout.join(' ') === 'table tr td /td /tr /table' ? 'cell' : 'range';
}

export function readSpreadsheetPaste(raw: string, html: string) {
  const shape = spreadsheetShape(html);
  if (!shape || !raw.trim()) return;
  pasteSize(raw);
  if (shape === 'range') return { kind: 'range' } as const;

  const input = raw.replace(/^\uFEFF/u, '');
  let text = input.replace(/(?:\r\n|[\r\n])$/u, '');
  if (/[\t\r\n]/u.test(text)) {
    const rows = readCopiedRows(input);
    if (rows?.length !== 1 || rows[0].length !== 1) return { kind: 'range' } as const;
    text = rows[0][0];
  }
  if (!text.trim()) return;
  if (text.length > objectTextLimit) throw new Error(t('Le texte dépasse les 8 192 caractères disponibles par objet.'));
  return { kind: 'cell', text } as const;
}

const count = (value: number) => value.toLocaleString(locale);
const refusals = {
  quotes: t('Guillemets mal placés dans le texte'),
  noteLength: t('{count} caractères au plus par post-it', { count: count(stickyBatchLimits.noteLength) }),
  notes: t('{count} post-it au plus', { count: count(stickyBatchLimits.notes) }),
} as const;

function tableText(rows: string[][]) {
  try {
    return serializeTableText(rows);
  } catch {
    // The existing grid codec is authoritative for cell and serialized-length limits.
    return;
  }
}

function prepareTable(rows: string[][], columns: number): ExternalPasteTable | ExternalPasteRefusal {
  if (columns > tableCapacity.columns || rows.length > tableCapacity.rows) {
    return { kind: 'table', reason: t('{rows} lignes et {columns} colonnes au plus', { rows: tableCapacity.rows, columns: tableCapacity.columns }) };
  }
  const rectangular = rows.map(row => [...row, ...Array<string>(columns - row.length).fill('')]);
  const text = tableText(rectangular);
  if (!text) return { kind: 'table', reason: t('Texte trop long pour un tableau') };
  const unheaded = tableText([Array.from({ length: columns }, (_, index) => t('Colonne {number}', { number: index + 1 })), ...rectangular]);
  return { kind: 'table', text, rows: rows.length, columns, ...(unheaded && { unheaded: { text: unheaded, rows: rows.length + 1 } }) };
}

function cellRefusal(issue: StickyCellIssue | null) {
  if (issue?.kind === 'too-many-notes') return refusals.notes;
  if (issue?.kind === 'note-too-long') return refusals.noteLength;
  return t('{rows} lignes et {columns} colonnes au plus', { rows: stickyCellLimits.rows, columns: stickyCellLimits.columns });
}

const pageOrigin = () => globalThis.location?.origin ?? '';

/** Une adresse par ligne, et rien d’autre. */
function addressLines(raw: string) {
  const lines = raw.replace(/^\uFEFF/u, '').split(lineBreak).map(line => line.trim()).filter(Boolean);
  const links = lines.map(pastedWebAddress);
  return links.every(link => link !== undefined) ? links : undefined;
}

/** Une ligne copiée avec sa fin n’ajoute pas de ligne vide au texte posé. */
export const withoutEndBreaks = (text: string) => text.slice(0, addressEnd(text, lineEnds));

/** Au-delà de cent paragraphes, ou d’un paragraphe trop long, les lignes se suivent dans des textes de cette taille environ. */
const pieceLength = 1500;

/** Une ligne plus longue qu’un objet se coupe entre deux phrases, sinon entre deux mots : rien ne s’en perd. */
function cutLine(line: string) {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > objectTextLimit) {
    const room = rest.slice(0, objectTextLimit);
    const end = Math.max(room.lastIndexOf('. '), room.lastIndexOf('? '), room.lastIndexOf('! ')) + 1 || room.lastIndexOf(' ');
    const at = end > objectTextLimit / 2 ? end : /[\uD800-\uDBFF]$/u.test(room) ? objectTextLimit - 1 : objectTextLimit;
    parts.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).trimStart();
  }
  return [...parts, rest];
}

/** Lignes consécutives réunies par paquets, sans dépasser le nombre d’objets d’un collage ni la taille d’un texte. */
function linePackets<Line extends { text: string }>(lines: readonly Line[]) {
  const total = lines.reduce((sum, { text }) => sum + text.length + 1, 0);
  // Une ligne très longue peut fermer un paquet à moitié plein : la moitié des places reste en réserve.
  const target = Math.min(objectTextLimit, Math.max(pieceLength, Math.ceil(total / (stickyBatchLimits.notes / 2))));
  const packets: { length: number; lines: Line[] }[] = [];
  for (const line of lines) {
    const last = packets.at(-1), length = line.text.length;
    if (last && last.length + 1 + length <= target) { last.lines.push(line); last.length += length + 1; }
    else packets.push({ length, lines: [line] });
  }
  return packets.map(packet => packet.lines);
}

/** La même coupe pour une ligne mise en forme : chaque part garde ses passages. */
function cutStyledLine(line: StyledLine): StyledLine[] {
  if (line.text.length <= objectTextLimit) return [line];
  let from = 0;
  return cutLine(line.text).map((text, index) => {
    const start = line.text.indexOf(text, from), end = from = start + text.length;
    const runs = line.runs.filter(run => run.start < end && run.end > start)
      .map(run => ({ ...run, start: Math.max(run.start, start) - start, end: Math.min(run.end, end) - start }));
    const { list: _list, ...rest } = line;
    return { ...(index ? rest : line), text, runs };
  });
}

/** Un document entier en plusieurs textes ; un seul suffirait à ce qui tient dans un bloc. */
function longDocument(lines: readonly string[], styled: StyledText | undefined, support: StyledSupport | undefined): ExternalPasteMode | undefined {
  const filled = styled?.lines.filter(line => line.text.trim());
  if (filled) {
    const pieces = linePackets(filled.flatMap(cutStyledLine)).map(packet => styledPiece(packet, support));
    if (pieces.length > 1 && pieces.length <= stickyBatchLimits.notes && pieces.every(piece => piece.text.length <= objectTextLimit)) {
      return { kind: 'paragraphs', grouped: true, texts: pieces.map(piece => piece.text), styles: pieces };
    }
  }
  const texts = linePackets(lines.flatMap(cutLine).map(text => ({ text }))).map(packet => packet.map(({ text }) => text).join('\n'));
  return texts.length > 1 && texts.length <= stickyBatchLimits.notes ? { kind: 'paragraphs', grouped: true, texts } : undefined;
}

/** `styled` porte le même texte avec sa mise en forme : chaque forme proposée garde ce que le tableau sait en tenir. */
export function prepareExternalBoardPaste(raw: string, spreadsheet?: { kind: 'range' }, origin = pageOrigin(),
  styled?: StyledText, support?: StyledSupport): ExternalBoardPaste | undefined {
  const size = Math.max(pasteSize(raw), styled ? pasteSize(styled.text) : 0);
  const oversized = raw.trim().length > objectTextLimit;
  if ((!spreadsheet && !styled && !oversized && !/[\t\r\n\u2028\u2029]/u.test(raw)) || !raw.trim()) return;
  const links = spreadsheet ? undefined : addressLines(raw);
  // Hors d’une carte, une invitation montrerait son jeton à tout lecteur du tableau.
  const text = styled?.text ?? withoutSecretLinks(raw.replace(/^\uFEFF/u, ''), origin);
  // A single column is still TSV. Quoted newlines belong to the cell, even without any tabs.
  const tabular = spreadsheet?.kind === 'range' || text.includes('\t');
  const rows = tabular ? spreadsheet ? readCopiedRows(text) : readDelimitedRows(text, '\t') : text.split(lineBreak).map(line => [line]);
  if (!tabular && rows?.at(-1)?.[0] === '') rows.pop();
  const populated = rows?.filter(row => row.some(cell => cell.trim())) ?? [];
  if (!tabular && !oversized && populated.length < 2) return;

  const modes: ExternalPasteMode[] = [];
  const refused: ExternalPasteRefusal[] = [];
  const offer = (mode: ExternalPasteMode | ExternalPasteRefusal) => 'reason' in mode ? refused.push(mode) : modes.push(mode);
  if (links) offer(links.length > stickyBatchLimits.notes ? { kind: 'link-cards', reason: t('{count} cartes au plus', { count: count(stickyBatchLimits.notes) }) }
    : { kind: 'link-cards', links });
  if (rows && populated.length) {
    const columns = rows.reduce((width, row) => Math.max(width, row.length), 0);
    offer(prepareTable(rows, columns));
    if (columns > 1) {
      const { layout, issue } = stickyCellLayoutFromRows(rows);
      offer(layout ? { kind: 'cell-notes', layout } : { kind: 'cell-notes', reason: cellRefusal(issue) });
    }
    const filled = styled?.lines.filter(line => line.text.trim());
    const notes = filled?.map(line => styledNote(line, support));
    const paragraphs = filled?.map(line => styledParagraph(line, support));
    const lines = populated.map(row => tabular ? row.join('\t') : row[0].trim());
    const longest = lines.reduce((length, line) => Math.max(length, line.length), 0);
    offer(lines.length > stickyBatchLimits.notes ? { kind: 'row-notes', reason: refusals.notes }
      : longest > stickyBatchLimits.noteLength ? { kind: 'row-notes', reason: refusals.noteLength } : { kind: 'row-notes', texts: notes?.map(note => note.text) ?? lines, ...(notes && { styles: notes }) });
    const crowded = lines.length > stickyBatchLimits.notes || Math.max(longest, ...(paragraphs ?? []).map(paragraph => paragraph.text.length)) > objectTextLimit;
    offer(crowded ? longDocument(lines, styled, support) ?? { kind: 'paragraphs', reason: t('{count} paragraphes au plus', { count: count(stickyBatchLimits.notes) }) }
        : { kind: 'paragraphs', texts: paragraphs?.map(paragraph => paragraph.text) ?? lines, ...(paragraphs && { styles: paragraphs }) });
  } else {
    const reason = rows ? t('Aucune cellule remplie') : refusals.quotes;
    for (const kind of ['table', 'cell-notes', 'row-notes', 'paragraphs'] as const) offer({ kind, reason });
  }
  // Le retour à la ligne qui termine une copie n’ajoute pas de ligne vide au bloc.
  const whole = styled && styledPiece(styled.lines, support);
  const block = whole?.text ?? withoutEndBreaks(text);
  offer(block.length > objectTextLimit ? { kind: 'block', reason: t('{count} caractères au plus', { count: count(objectTextLimit) }) } : { kind: 'block', text: block, ...(whole && { styles: [whole] }) });
  if (!modes.length) throw new Error(t('Le contenu ne tient dans aucun format de collage. Choisissez une plage plus petite.'));
  const sample = text.trim().split(lineBreak).map(line => line.trim().replace(/\s+/gu, ' ')).filter(Boolean).join(' · ');
  const letters = Array.from(sample);
  const preview = letters.length > maxCaption ? `${letters.slice(0, maxCaption).join('')}…` : sample;
  return { modes, refused, preview, ...(size >= pasteWarning && { notice: t('Ce collage est volumineux ({kilobytes} Ko) : le tableau peut mettre un moment à l’afficher.', { kilobytes: kilobytes(size) }) }) };
}

/** Taille d’un texte collé : celle d’un paragraphe du panneau. Les textes déjà posés ne changent pas. */
export const pastedTextSize = 46;

function paragraphHeight(text: string) {
  return Math.max(64, text.split(lineBreak).reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / 24)), 0) * 32 + 20);
}

type Fit = (object: BoardObject, format?: BoardLabelTextFormat) => number;
type Laid = { bounds: { x: number; y: number; w: number; h: number }; objects: BoardObject[]; formats?: { objectId: string; format: BoardLabelTextFormat }[] };

/** Au-delà, le collage et sa mise en forme ne tiennent plus dans un seul envoi : le texte passe seul. */
const styledBatchLimit = 440 * 1024;

/** `fit` mesure la hauteur réelle d’un texte ; sans elle, une estimation large évite tout chevauchement. `textWidth` : place laissée à un texte, bornée sur un petit écran. */
export function placeExternalBoardPaste(mode: ExternalPasteMode, center: Point, color: string, frame?: Frame, fit?: Fit, textWidth = 500): Laid {
  const styles = 'styles' in mode ? mode.styles : undefined;
  const laid = placeForms(mode, center, color, frame, fit, textWidth);
  const formats = laid.objects.flatMap(({ id }, index) => styles?.[index]?.format ? [{ objectId: id, format: styles[index].format }] : []);
  if (!formats.length || new TextEncoder().encode(JSON.stringify([laid.objects, formats])).byteLength > styledBatchLimit) return laid;
  return { ...laid, formats };
}

/** Vrai si la forme choisie laisse une partie de la mise en forme derrière elle. */
export const losesStyle = (mode: ExternalPasteMode, laid: Laid) => 'styles' in mode
  && Boolean(mode.styles?.some(style => style.lost) || !laid.formats && mode.styles?.some(style => style.format));

/** `small` : un long document en plusieurs blocs, ou un texte qui ne tiendrait pas dans sa zone, garde des lettres deux fois plus petites. */
function placeForms(mode: ExternalPasteMode, center: Point, color: string, frame?: Frame, fit?: Fit, textWidth = 500, small = 'grouped' in mode && Boolean(mode.grouped)): Laid {
  if (mode.kind === 'cell-notes') return stickyCellBatchPlacement(mode.layout, center, color, frame);
  if (mode.kind === 'link-cards') return linkCardRows(mode.links, pageOrigin(), center, frame && { id: frame.id, left: frame.x + 8,
    top: frameContentTop(frame) + 8, right: frame.x + frame.w - 8, bottom: frame.y + frame.h - 8 });
  if (mode.kind === 'row-notes') return stickyBatchPlacement(mode.texts, center, color, frame);

  const table = mode.kind === 'table';
  const styles = table ? undefined : mode.styles;
  const items = mode.kind === 'paragraphs' ? mode.texts : [mode.text];
  const letters = items.map((_, index) => table ? undefined : small ? styles?.[index].fontSize && Math.round(styles[index].fontSize / 2) : styles?.[index].fontSize ?? pastedTextSize);
  const plain = { w: table ? Math.max(280, mode.columns * 112) : small ? Math.min(320, textWidth) : textWidth, h: table ? Math.max(185, mode.rows * 36) : 0 };
  // Les cellules longues agrandissent leurs lignes, tant que la zone visée les accueille.
  const grown = table ? fittedTable({ id: '', type: 'table', text: mode.text, x: 0, y: 0, ...plain, ...(mode.dynamic && { points: pastedDynamicPoints(), w: Math.min(mode.columns * 200, Math.max(mode.columns * 112, frame ? frame.w - 16 : Infinity)), h: mode.rows * 48 }) },
    frame && { w: frame.w - 16, h: frame.y + frame.h - frameContentTop(frame) - 16 }) : undefined;
  const roomX = frame ? Math.min(1e8, frame.x + frame.w - 8) - Math.max(-1e8, frame.x + 8) : Infinity;
  // Un texte garde la taille de ses lettres : dans une zone étroite, il se mesure à la largeur qu’il y prendra.
  const width = grown?.w ?? Math.min(plain.w, Math.max(plain.w / 2, roomX));
  const heights = grown ? [grown.h]
    : items.map((text, index) => fit?.({ id: '', type: 'text', text, x: 0, y: 0, w: width, h: 0, ...(letters[index] && { fontSize: letters[index] }) }, styles?.[index].format)
      ?? paragraphHeight(text) * (plain.w / width) * Math.max(1, (letters[index] ?? 23) / 23) ** 1.5);
  const gap = 16;
  const height = heights.reduce((total, item) => total + item, gap * (items.length - 1));
  const limit = 1e8;
  const left = frame ? Math.max(-limit, frame.x + gap / 2) : -limit;
  const top = frame ? Math.max(-limit, frameContentTop(frame) + gap / 2) : -limit;
  const right = frame ? Math.min(limit, frame.x + frame.w - gap / 2) : limit;
  const bottom = frame ? Math.min(limit, frame.y + frame.h - gap / 2) : limit;
  const scale = Math.min(1, (right - left) / width, (bottom - top) / height);
  if (!table && !small && scale < 1) return placeForms(mode, center, color, frame, fit, textWidth, true);
  if (scale < (table ? 0.5 : 1)) throw new Error(t('La zone est trop petite pour ce collage. Choisissez un autre format ou répartissez les données.'));
  const w = width * scale, h = height * scale;
  const x = Math.max(left, Math.min(right - w, center.x - w / 2));
  const y = Math.max(top, Math.min(bottom - h, center.y - h / 2));
  let nextY = y;
  const objects: BoardObject[] = items.map((text, index) => {
    const object: BoardObject = { id: crypto.randomUUID(), type: table ? 'table' : 'text', text,
      x, y: nextY, w, h: heights[index] * scale, ...(grown?.points && { points: grown.points }), ...(table && mode.dynamic && { stroke: '#c9ccd8', strokeWidth: 1 }), ...(letters[index] && { fontSize: letters[index] }), ...(frame && { frameParentId: frame.id }) };
    nextY += (heights[index] + gap) * scale;
    return object;
  });
  return { bounds: { x, y, w, h }, objects };
}
