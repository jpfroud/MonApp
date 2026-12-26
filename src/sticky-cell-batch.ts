import { stickyBatchLimits } from './sticky-batch.ts';
import { readDelimitedRows } from './table.ts';

export const stickyCellLimits = { rows: 50, columns: 100 } as const;

export type StickyCellLayout = { rows: number; columns: number; cells: Array<{ text: string; row: number; column: number }> };
export type StickyCellIssue = { kind: 'input-too-long' | 'malformed' | 'grid-too-large' | 'too-many-notes' }
  | { kind: 'note-too-long'; row: number; column: number };

export function parseStickyCellBatch(input: string): { layout: StickyCellLayout | null; issue: StickyCellIssue | null } {
  if (input.length > stickyBatchLimits.inputLength) return { layout: null, issue: { kind: 'input-too-long' } };
  const source = readDelimitedRows(input.replace(/^\uFEFF/u, ''), '\t');
  if (!source) return { layout: null, issue: { kind: 'malformed' } };
  return stickyCellLayoutFromRows(source);
}

export function stickyCellLayoutFromRows(source: readonly (readonly string[])[]): { layout: StickyCellLayout | null; issue: StickyCellIssue | null } {
  const rows = source.length;
  const columns = source.reduce((maximum, row) => Math.max(maximum, row.length), 0);
  if (rows > stickyCellLimits.rows || columns > stickyCellLimits.columns) {
    return { layout: null, issue: { kind: 'grid-too-large' } };
  }

  const cells: StickyCellLayout['cells'] = [];
  for (const [row, values] of source.entries()) {
    for (const [column, text] of values.entries()) {
      if (!text.trim()) continue;
      if (text.length > stickyBatchLimits.noteLength) return { layout: null, issue: { kind: 'note-too-long', row, column } };
      if (cells.length === stickyBatchLimits.notes) return { layout: null, issue: { kind: 'too-many-notes' } };
      cells.push({ text, row, column });
    }
  }
  return { layout: { rows, columns, cells }, issue: null };
}
