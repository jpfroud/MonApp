import type { BoardObject, Point } from './model';
import type { StickyCellLayout } from './sticky-cell-batch';
import { defaultStickyDimensions } from './sticky-appearance.ts';
import { frameContentTop } from '../server/frame-appearance.mjs';
import { t } from './i18n/text.ts';

export const stickyBatchLimits = { notes: 100, noteLength: 600, inputLength: 64 * 1024 } as const;

export type StickyBatchIssue = { kind: 'input-too-long' | 'too-many-notes' } | { kind: 'note-too-long'; line: number };

export function parseStickyBatch(input: string): { notes: string[]; issue: StickyBatchIssue | null } {
  if (input.length > stickyBatchLimits.inputLength) return { notes: [], issue: { kind: 'input-too-long' } };
  const notes: string[] = [];
  for (const [index, line] of input.split(/\r\n|[\r\n\u2028\u2029]/u).entries()) {
    const note = line.trim();
    if (!note) continue;
    if (note.length > stickyBatchLimits.noteLength) return { notes: [], issue: { kind: 'note-too-long', line: index + 1 } };
    if (notes.length === stickyBatchLimits.notes) return { notes: [], issue: { kind: 'too-many-notes' } };
    notes.push(note);
  }
  return { notes, issue: null };
}

export function stickyBatchPlacement(notes: readonly string[], center: Point, color: string,
  frame?: Pick<BoardObject, 'id' | 'x' | 'y' | 'w' | 'h'>) {
  const columns = Math.ceil(Math.sqrt(notes.length));
  const rows = Math.ceil(notes.length / columns);
  const cells = notes.map((text, index) => ({ text, row: Math.floor(index / columns), column: index % columns }));
  return stickyCellBatchPlacement({ rows, columns, cells }, center, color, frame);
}

export function stickyCellBatchPlacement({ rows, columns, cells }: StickyCellLayout, center: Point, color: string,
  frame?: Pick<BoardObject, 'id' | 'x' | 'y' | 'w' | 'h'>) {
  if (!cells.length) throw new Error(t('Ajoutez au moins une cellule ou une idée contenant du texte.'));
  const { w: width, h: height } = defaultStickyDimensions;
  const gap = 24;
  const limit = 1e8;
  const widthAtFullSize = columns * (width + gap) - gap;
  const heightAtFullSize = rows * (height + gap) - gap;
  const left = frame ? Math.max(-limit, frame.x) + gap / 2 : -limit;
  const top = frame ? Math.max(-limit, frameContentTop(frame)) + gap / 2 : -limit;
  const right = frame ? Math.min(limit, frame.x + frame.w) - gap / 2 : limit;
  const bottom = frame ? Math.min(limit, frame.y + frame.h) - gap / 2 : limit;
  const scale = Math.min(1, (right - left) / widthAtFullSize, (bottom - top) / heightAtFullSize);
  if (scale < 0.5) throw new Error(t('La zone est trop petite pour ce lot. Répartissez la saisie en plusieurs lots.'));
  const w = widthAtFullSize * scale;
  const h = heightAtFullSize * scale;
  const x = Math.max(left, Math.min(right - w, center.x - w / 2));
  const y = Math.max(top, Math.min(bottom - h, center.y - h / 2));
  const objects: BoardObject[] = cells.map(({ text, row, column }) => ({ id: crypto.randomUUID(), type: 'sticky', text, color,
    x: x + column * (width + gap) * scale,
    y: y + row * (height + gap) * scale,
    w: width * scale, h: height * scale, ...(frame && { frameParentId: frame.id }) }));
  return { bounds: { x, y, w, h }, objects };
}
