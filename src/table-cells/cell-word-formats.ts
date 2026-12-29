import type { BoardCellTextFormat } from '../../server/board-rich-text.mjs';
import type { TableFieldState } from '../../server/table-field-data.mjs';
import type { TableRows } from '../../server/table-text.mjs';
import { boardRichTextLimits } from '../../server/board-rich-text.mjs';
import { changedDraftRange, rebaseBoardRichTextDraft, type DraftEditHint } from '../board-rich-text-draft.ts';

/** Une correction d’un seul tenant dans une cellule : le texte obtenu, et où elle a eu lieu. */
export interface CellTextStep { text: string; hint: DraftEditHint }
/** Mots mis en forme avant et après une écriture du tableau. */
export interface CellWordFormats { expected: BoardCellTextFormat | null; next: BoardCellTextFormat | null }

type Columns = NonNullable<TableFieldState['fields']>;
interface Grid { rows: TableRows; columns: Columns; lines: readonly string[] }

/** Retient une frappe ; celles qui se suivent au même endroit n’en font qu’une. */
export function addTextStep(steps: readonly CellTextStep[], original: string, text: string, selection: { start: number; end: number }, caret: number): CellTextStep[] {
  const last = steps.at(-1);
  const previous = last?.text ?? original;
  const made = changedDraftRange(previous, text, { before: selection, caret });
  if (last) {
    const { before, caret: until } = last.hint;
    // La nouvelle correction touche la précédente : les deux forment une seule plage de l’ancien texte.
    if (made.start <= until && made.oldEnd >= before.start) {
      const start = Math.min(before.start, made.start);
      const end = before.end + Math.max(0, made.oldEnd - until);
      return [...steps.slice(0, -1), { text, hint: { before: { start, end }, caret: Math.max(until, made.oldEnd) + made.newEnd - made.oldEnd } }];
    }
  }
  return [...steps, { text, hint: { before: { start: made.start, end: made.oldEnd }, caret: made.newEnd } }];
}

/**
 * Fait suivre les mots mis en forme quand le tableau change : une cellule réécrite garde ce qui n’a pas été touché,
 * une ligne ou une colonne retirée part avec les siens, une copie prend ceux de son modèle.
 */
export function followCellWords(format: BoardCellTextFormat, before: Grid, after: Grid, { copied, steps, replaced }: {
  /** Cellules dont le texte est remplacé par un collage : leur ancien style, et surtout leurs liens, partent avec lui. */
  replaced?: readonly { row: number; column: number }[];
  copied?: { axis: 'row' | 'column'; source: number; index: number };
  /** Corrections faites dans une cellule, rangée par ses identifiants. */
  steps?: (row: number, column: number) => readonly CellTextStep[] | undefined;
} = {}): BoardCellTextFormat | null {
  const followed = format.cells.flatMap(cell => {
    const row = before.lines.indexOf(cell.rowId) + 1, column = before.columns.findIndex(({ id }) => id === cell.columnId);
    const text = before.rows[row]?.[column];
    if (!row || text === undefined) return [];
    if (replaced?.some(place => place.row === row && place.column === column) && after.rows[row]?.[column] !== text) return [];
    const places = [{ rowId: cell.rowId, columnId: cell.columnId }];
    if (copied?.axis === 'row' && copied.source === row) places.push({ rowId: after.lines[copied.index - 1], columnId: cell.columnId });
    if (copied?.axis === 'column' && copied.source === column) places.push({ rowId: cell.rowId, columnId: after.columns[copied.index].id });
    return places.flatMap((place, copy) => {
      const line = after.lines.indexOf(place.rowId) + 1, rank = after.columns.findIndex(({ id, kind, formula }) => id === place.columnId && kind === 'text' && !formula);
      const next = line && rank >= 0 ? after.rows[line]?.[rank] : undefined;
      if (!next) return [];
      let label: typeof cell.format | undefined = cell.format, current = text;
      const made = next === text ? undefined : steps?.(row, column);
      for (const step of [...made?.at(-1)?.text === next ? made : [], ...next === text || made?.at(-1)?.text === next ? [] : [{ text: next, hint: undefined }]]) {
        const rebased = rebaseBoardRichTextDraft(current, step.text, label ? { version: 1, label } : null, step.hint);
        label = rebased.ok ? rebased.format?.label : undefined;
        current = step.text;
      }
      return label ? [{ copy, entry: { ...place, format: label } }] : [];
    });
  });
  // Le serveur borne ce qu’un tableau garde. Au-delà, les copies perdent leur style les premières : la ligne, elle, se copie toujours.
  const cells: BoardCellTextFormat['cells'] = [];
  let bytes = 40;
  for (const { entry } of followed.sort((a, b) => a.copy - b.copy)) {
    bytes += new TextEncoder().encode(JSON.stringify(entry)).byteLength + 1;
    if (cells.length === boardRichTextLimits.cells || bytes > boardRichTextLimits.encodedBytes) break;
    cells.push(entry);
  }
  return cells.length ? { ...format, cells } : null;
}
