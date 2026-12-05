import type { BoardObject, Point } from './model';
import { stickyBatchLimits, stickyBatchPlacement, stickyCellBatchPlacement } from './sticky-batch.ts';
import { stickyCellLayoutFromRows, type StickyCellLayout } from './sticky-cell-batch.ts';
import { readDelimitedRows, serializeTableText, tableColumnLimit, tableRowLimit } from './table.ts';
import { tableTextLimit } from '../server/table-text.mjs';

type Frame = Pick<BoardObject, 'id' | 'x' | 'y' | 'w' | 'h'>;
type ExternalPasteOption = { kind: 'table'; text: string; rows: number; columns: number }
  | { kind: 'cell-notes'; layout: StickyCellLayout }
  | { kind: 'row-notes'; texts: readonly string[] }
  | { kind: 'paragraphs'; texts: readonly string[] }
  | { kind: 'block'; text: string };

export type ExternalBoardPaste = { modes: ExternalPasteOption[]; preview: string };

const lineBreak = /\r\n|[\r\n\u2028\u2029]/u;
const maxCaption = 120;

function prepareTable(rows: string[][], columns: number): ExternalPasteOption | undefined {
  if (!columns || columns > tableColumnLimit || !rows.length || rows.length > tableRowLimit) return;
  const rectangular = rows.map(row => [...row, ...Array<string>(columns - row.length).fill('')]);
  try {
    return { kind: 'table', text: serializeTableText(rectangular), rows: rows.length, columns };
  } catch {
    // The existing grid codec is authoritative for cell and serialized-length limits.
    return;
  }
}

export function prepareExternalBoardPaste(raw: string): ExternalBoardPaste | undefined {
  if (!/[\t\r\n\u2028\u2029]/u.test(raw) || !raw.trim()) return;
  if (raw.length > stickyBatchLimits.inputLength) throw new Error('Le collage dépasse 65 536 caractères. Choisissez une plage plus petite.');
  const text = raw.replace(/^\uFEFF/u, '');
  const tabular = text.includes('\t');
  const rows = tabular ? readDelimitedRows(text, '\t') : text.split(lineBreak).map(line => [line]);
  if (!tabular && rows?.at(-1)?.[0] === '') rows.pop();
  const populated = rows?.filter(row => row.some(cell => cell.trim())) ?? [];
  if (!tabular && populated.length < 2) return;

  const modes: ExternalPasteOption[] = [];
  if (rows && populated.length) {
    const columns = rows.reduce((width, row) => Math.max(width, row.length), 0);
    const table = prepareTable(rows, columns);
    if (table) modes.push(table);
    if (tabular) {
      const { layout } = stickyCellLayoutFromRows(rows);
      if (layout?.cells.length) modes.push({ kind: 'cell-notes', layout });
    }
    if (populated.length <= stickyBatchLimits.notes) {
      const lines = populated.map(row => tabular ? row.join('\t') : row[0].trim());
      if (lines.every(line => line.length <= stickyBatchLimits.noteLength)) modes.push({ kind: 'row-notes', texts: lines });
      if (lines.every(line => line.length <= tableTextLimit)) modes.push({ kind: 'paragraphs', texts: lines });
    }
  }
  if (text.length <= tableTextLimit) modes.push({ kind: 'block', text });
  if (!modes.length) throw new Error('Le contenu ne tient dans aucun format de collage. Choisissez une plage plus petite.');
  const sample = text.trim().replace(/\s+/gu, ' ');
  const letters = Array.from(sample);
  const preview = letters.length > maxCaption ? `${letters.slice(0, maxCaption).join('')}…` : sample;
  return { modes, preview };
}

function paragraphHeight(text: string) {
  return Math.max(64, text.split(lineBreak).reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / 24)), 0) * 32 + 20);
}

export function placeExternalBoardPaste(mode: ExternalPasteOption, center: Point, color: string, frame?: Frame) {
  if (mode.kind === 'cell-notes') return stickyCellBatchPlacement(mode.layout, center, color, frame);
  if (mode.kind === 'row-notes') return stickyBatchPlacement(mode.texts, center, color, frame);

  const table = mode.kind === 'table';
  const items = mode.kind === 'paragraphs' ? mode.texts : [mode.text];
  const width = table ? Math.max(280, mode.columns * 112) : 320;
  const heights = table ? [Math.max(185, mode.rows * 36)] : items.map(paragraphHeight);
  const gap = 16;
  const height = heights.reduce((total, item) => total + item, gap * (items.length - 1));
  const limit = 1e8;
  const left = frame ? Math.max(-limit, frame.x + gap / 2) : -limit;
  const top = frame ? Math.max(-limit, frame.y + gap / 2) : -limit;
  const right = frame ? Math.min(limit, frame.x + frame.w - gap / 2) : limit;
  const bottom = frame ? Math.min(limit, frame.y + frame.h - gap / 2) : limit;
  const scale = Math.min(1, (right - left) / width, (bottom - top) / height);
  if (scale < 0.5) throw new Error('Le cadre est trop petit pour ce collage. Choisissez un autre format ou répartissez les données.');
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
