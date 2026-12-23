import type { BoardObject, Point } from './model';
import { canevifCardTitle, canevifLink, linkCardRows } from './links/link-card.ts';
import { pastedWebAddress } from './links/web-address.ts';
import { stickyBatchLimits, stickyBatchPlacement, stickyCellBatchPlacement } from './sticky-batch.ts';
import { stickyCellLayoutFromRows, stickyCellLimits, type StickyCellIssue, type StickyCellLayout } from './sticky-cell-batch.ts';
import { readDelimitedRows, serializeTableText, tableColumnLimit, tableRowLimit } from './table.ts';
import { frameContentTop } from '../server/frame-appearance.mjs';
import { tableTextLimit } from '../server/table-text.mjs';

type Frame = Pick<BoardObject, 'id' | 'x' | 'y' | 'w' | 'h'>;
type ExternalPasteTable = { kind: 'table'; text: string; rows: number; columns: number;
  /** La même grille quand la première ligne collée n’est pas un en-tête ; absente si la ligne ajoutée ne tient plus. */
  unheaded?: { text: string; rows: number } };
export type ExternalPasteMode = ExternalPasteTable
  | { kind: 'link-cards'; links: readonly string[] }
  | { kind: 'cell-notes'; layout: StickyCellLayout }
  | { kind: 'row-notes'; texts: readonly string[] }
  | { kind: 'paragraphs'; texts: readonly string[] }
  | { kind: 'block'; text: string };
export type ExternalPasteKind = ExternalPasteMode['kind'];

/** Un format que ce texte dépasse reste annoncé avec sa raison, pour que le choix garde la même forme à chaque collage. */
type ExternalPasteRefusal = { kind: ExternalPasteKind; reason: string };
export type ExternalBoardPaste = { modes: ExternalPasteMode[]; refused: ExternalPasteRefusal[]; preview: string };

const lineBreak = /\r\n|[\r\n\u2028\u2029]/u;
const maxCaption = 120;

export const spreadsheetHtmlLimit = 64 * 1024;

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
  if (raw.length > stickyBatchLimits.inputLength) throw new Error('Le collage dépasse 65 536 caractères. Choisissez une plage plus petite.');
  if (shape === 'range') return { kind: 'range' } as const;

  const input = raw.replace(/^\uFEFF/u, '');
  let text = input.replace(/(?:\r\n|[\r\n])$/u, '');
  if (/[\t\r\n]/u.test(text)) {
    const rows = readDelimitedRows(input, '\t');
    if (rows?.length !== 1 || rows[0].length !== 1) return { kind: 'range' } as const;
    text = rows[0][0];
  }
  if (!text.trim()) return;
  if (text.length > tableTextLimit) throw new Error('Le texte dépasse les 8 192 caractères disponibles par objet.');
  return { kind: 'cell', text } as const;
}

const count = (value: number) => value.toLocaleString('fr-FR');
const refusals = {
  quotes: 'Guillemets mal placés dans le texte',
  noteLength: `${count(stickyBatchLimits.noteLength)} caractères au plus par post-it`,
  notes: `${count(stickyBatchLimits.notes)} post-it au plus`,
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
  if (columns > tableColumnLimit || rows.length > tableRowLimit) {
    return { kind: 'table', reason: `${tableRowLimit} lignes et ${tableColumnLimit} colonnes au plus` };
  }
  const rectangular = rows.map(row => [...row, ...Array<string>(columns - row.length).fill('')]);
  const text = tableText(rectangular);
  if (!text) return { kind: 'table', reason: 'Texte trop long pour un tableau' };
  const unheaded = tableText([Array.from({ length: columns }, (_, index) => `Colonne ${index + 1}`), ...rectangular]);
  return { kind: 'table', text, rows: rows.length, columns, ...(unheaded && { unheaded: { text: unheaded, rows: rows.length + 1 } }) };
}

function cellRefusal(issue: StickyCellIssue | null) {
  if (issue?.kind === 'too-many-notes') return refusals.notes;
  if (issue?.kind === 'note-too-long') return refusals.noteLength;
  return `${stickyCellLimits.rows} lignes et ${stickyCellLimits.columns} colonnes au plus`;
}

const pageOrigin = () => globalThis.location?.origin ?? '';

/** Une adresse par ligne, et rien d’autre. */
function addressLines(raw: string) {
  const lines = raw.replace(/^\uFEFF/u, '').split(lineBreak).map(line => line.trim()).filter(Boolean);
  const links = lines.map(pastedWebAddress);
  return links.every(link => link !== undefined) ? links : undefined;
}

export function prepareExternalBoardPaste(raw: string, spreadsheet?: { kind: 'range' }, origin = pageOrigin()): ExternalBoardPaste | undefined {
  if ((!spreadsheet && !/[\t\r\n\u2028\u2029]/u.test(raw)) || !raw.trim()) return;
  if (raw.length > stickyBatchLimits.inputLength) throw new Error('Le collage dépasse 65 536 caractères. Choisissez une plage plus petite.');
  const links = spreadsheet ? undefined : addressLines(raw);
  // Hors d’une carte, une invitation montrerait son jeton à tout lecteur du tableau.
  const text = links ? raw.replace(/^\uFEFF/u, '').split(lineBreak).map(line => {
    const link = pastedWebAddress(line);
    return link && canevifLink(link, origin)?.kind === 'other' ? canevifCardTitle : line;
  }).join('\n') : raw.replace(/^\uFEFF/u, '');
  // A single column is still TSV. Quoted newlines belong to the cell, even without any tabs.
  const tabular = spreadsheet?.kind === 'range' || text.includes('\t');
  const rows = tabular ? readDelimitedRows(text, '\t') : text.split(lineBreak).map(line => [line]);
  if (!tabular && rows?.at(-1)?.[0] === '') rows.pop();
  const populated = rows?.filter(row => row.some(cell => cell.trim())) ?? [];
  if (!tabular && populated.length < 2) return;

  const modes: ExternalPasteMode[] = [];
  const refused: ExternalPasteRefusal[] = [];
  const offer = (mode: ExternalPasteMode | ExternalPasteRefusal) => 'reason' in mode ? refused.push(mode) : modes.push(mode);
  if (links) offer(links.length > stickyBatchLimits.notes ? { kind: 'link-cards', reason: `${count(stickyBatchLimits.notes)} cartes au plus` }
    : { kind: 'link-cards', links });
  if (rows && populated.length) {
    const columns = rows.reduce((width, row) => Math.max(width, row.length), 0);
    offer(prepareTable(rows, columns));
    if (columns > 1) {
      const { layout, issue } = stickyCellLayoutFromRows(rows);
      offer(layout ? { kind: 'cell-notes', layout } : { kind: 'cell-notes', reason: cellRefusal(issue) });
    }
    const lines = populated.map(row => tabular ? row.join('\t') : row[0].trim());
    const longest = lines.reduce((length, line) => Math.max(length, line.length), 0);
    offer(lines.length > stickyBatchLimits.notes ? { kind: 'row-notes', reason: refusals.notes }
      : longest > stickyBatchLimits.noteLength ? { kind: 'row-notes', reason: refusals.noteLength } : { kind: 'row-notes', texts: lines });
    offer(lines.length > stickyBatchLimits.notes ? { kind: 'paragraphs', reason: `${count(stickyBatchLimits.notes)} paragraphes au plus` }
      : longest > tableTextLimit ? { kind: 'paragraphs', reason: `${count(tableTextLimit)} caractères au plus par paragraphe` }
        : { kind: 'paragraphs', texts: lines });
  } else {
    const reason = rows ? 'Aucune cellule remplie' : refusals.quotes;
    for (const kind of ['table', 'cell-notes', 'row-notes', 'paragraphs'] as const) offer({ kind, reason });
  }
  // Le retour à la ligne qui termine une copie n’ajoute pas de ligne vide au bloc.
  const block = text.replace(/[\r\n\u2028\u2029]+$/u, '');
  offer(block.length > tableTextLimit ? { kind: 'block', reason: `${count(tableTextLimit)} caractères au plus` } : { kind: 'block', text: block });
  if (!modes.length) throw new Error('Le contenu ne tient dans aucun format de collage. Choisissez une plage plus petite.');
  const sample = text.trim().split(lineBreak).map(line => line.trim().replace(/\s+/gu, ' ')).filter(Boolean).join(' · ');
  const letters = Array.from(sample);
  const preview = letters.length > maxCaption ? `${letters.slice(0, maxCaption).join('')}…` : sample;
  return { modes, refused, preview };
}

function paragraphHeight(text: string) {
  return Math.max(64, text.split(lineBreak).reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / 24)), 0) * 32 + 20);
}

/** `fit` mesure la hauteur réelle d’un texte ; sans elle, une estimation large évite tout chevauchement. */
export function placeExternalBoardPaste(mode: ExternalPasteMode, center: Point, color: string, frame?: Frame, fit?: (object: BoardObject) => number) {
  if (mode.kind === 'cell-notes') return stickyCellBatchPlacement(mode.layout, center, color, frame);
  if (mode.kind === 'link-cards') return linkCardRows(mode.links, pageOrigin(), center, frame && { id: frame.id, left: frame.x + 8,
    top: frameContentTop(frame) + 8, right: frame.x + frame.w - 8, bottom: frame.y + frame.h - 8 });
  if (mode.kind === 'row-notes') return stickyBatchPlacement(mode.texts, center, color, frame);

  const table = mode.kind === 'table';
  const items = mode.kind === 'paragraphs' ? mode.texts : [mode.text];
  const width = table ? Math.max(280, mode.columns * 112) : 320;
  const heights = table ? [Math.max(185, mode.rows * 36)]
    : items.map(text => fit?.({ id: '', type: 'text', text, x: 0, y: 0, w: width, h: 0 }) ?? paragraphHeight(text));
  const gap = 16;
  const height = heights.reduce((total, item) => total + item, gap * (items.length - 1));
  const limit = 1e8;
  const left = frame ? Math.max(-limit, frame.x + gap / 2) : -limit;
  const top = frame ? Math.max(-limit, frameContentTop(frame) + gap / 2) : -limit;
  const right = frame ? Math.min(limit, frame.x + frame.w - gap / 2) : limit;
  const bottom = frame ? Math.min(limit, frame.y + frame.h - gap / 2) : limit;
  const scale = Math.min(1, (right - left) / width, (bottom - top) / height);
  if (scale < 0.5) throw new Error('La zone est trop petite pour ce collage. Choisissez un autre format ou répartissez les données.');
  const w = width * scale, h = height * scale;
  const x = Math.max(left, Math.min(right - w, center.x - w / 2));
  const y = Math.max(top, Math.min(bottom - h, center.y - h / 2));
  let nextY = y;
  const objects: BoardObject[] = items.map((text, index) => {
    const object: BoardObject = { id: crypto.randomUUID(), type: table ? 'table' : 'text', text,
      x, y: nextY, w, h: heights[index] * scale, ...(frame && { frameParentId: frame.id }) };
    nextY += (heights[index] + gap) * scale;
    return object;
  });
  return { bounds: { x, y, w, h }, objects };
}
