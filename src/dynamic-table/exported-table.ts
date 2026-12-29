import { createTextMeasure } from '../text-measure.ts';
import type { BoardPaper } from '../board-background.ts';
import { readsRightToLeft, withDirection, writesRightToLeft } from '../bidi.ts';
import { inkOnFill, paperUnder } from '../canvas-object-style.ts';
import { frameTitleLine } from '../frame-title-line.ts';
import type { BoardObject } from '../model';
import { plainCanvasLines } from '../plain-text-lines.ts';
import { layoutTable, type TableStyle } from '../table-style.ts';
import type { TableRows } from '../table.ts';
import { dynamicStyleOf, overlayView, shownTableName, viewGroup } from './dynamic-table.ts';
import { shownDate } from './shown-date.ts';
import { shownColumns, viewGroups } from './table-views.ts';
import type { ColumnKind, TableView } from './dynamic-table-style.ts';
import { tableLanes } from './table-lanes.ts';
import { t } from '../i18n/text.ts';

// À l’écran, le nom, le type des colonnes et la vue « Colonnes » sont des éléments de page posés sur le tableau.
// Une image ou un PDF ne les a pas : ils se dessinent ici, sans leurs boutons.

type Box = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
export type TableMark =
  | Box & { kind: 'rect'; radius: number; fill: string; stroke?: string }
  | { kind: 'text'; x: number; baseline: number; size: number; weight: number; color: string; text: string; end?: true;
    /** Posé hors du tableau : son encre suit le fond. */
    onPaper?: true }
  /** Tracé sur 24 × 24, sans remplissage. */
  | { kind: 'icon'; x: number; y: number; side: number; color: string; path: string };
export interface ExportedTable {
  /** Tout ce que le tableau occupe, nom compris. */
  box: Box;
  marks: TableMark[];
  /** La vue « Colonnes » remplace la grille. */
  lanes: boolean;
}

export const exportedTableFont = 'Inter, Segoe UI, sans-serif'; // hors traduction : police
const ink = '#242638', muted = '#5d6075';
const nameSize = 16, nameRise = 12, nameSpace = 32, iconSide = 16, iconGap = 8;
const laneGap = 12, lanePadding = 10, laneMinimum = 200, cardGap = 8, cardPadding = 10, leading = 1.35;

export const kindIcons: Record<ColumnKind, string> = {
  text: 'M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2M12 4v16M9 20h6',
  choice: 'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M13 12a1 1 0 1 1-2 0a1 1 0 1 1 2 0',
  check: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 12l2 2l4-4',
  date: 'M8 2v4M16 2v4M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 10h18',
  paragraph: 'M13 4v16M17 4v16M19 4H9.5a4.5 4.5 0 0 0 0 9H13',
  number: 'M4 9h16M4 15h16M10 3L8 21M16 3l-2 18',
  multi: 'M12 15l2 2l4-4M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2zM4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
  url: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  person: 'M17 8a5 5 0 1 1-10 0a5 5 0 1 1 10 0M20 21a8 8 0 0 0-16 0',
};

type Measure = (text: string, size: number, weight: number) => number;
const textMeasure = createTextMeasure();
const measure: Measure = (text, size, weight) => {
  const context = textMeasure();
  if (!context) return [...text].length * size * 0.55;
  context.font = `${weight} ${size}px ${exportedTableFont}`;
  return context.measureText(text).width;
};

const known = new WeakMap<BoardObject, Record<string, ExportedTable>>();

/** Ce qu’un export ajoute à un tableau dynamique ; rien pour un tableau ordinaire. `lanes` : tableaux que la personne regarde en colonnes. */
export function exportedTable(object: BoardObject, lanes?: ReadonlyMap<string, string>): ExportedTable | undefined {
  const dynamic = dynamicStyleOf(object);
  if (!dynamic || object.w <= 0 || object.h <= 0) return;
  const { rows, style } = layoutTable(object, { x: object.x, y: object.y, width: object.w, height: object.h });
  const shown = overlayView(dynamic, lanes?.get(object.id), rows[0].length), group = shown && viewGroup(dynamic, shown, rows[0].length);
  const view = shown?.id ?? 'table';
  const views = known.get(object) ?? {};
  known.set(object, views);
  return views[view] ??= build();

  function build(): ExportedTable {
    const { box, marks } = !shown ? { box: { x: object.x, y: object.y, w: object.w, h: object.h }, marks: dynamic!.asking ? [] : columnMarks(object, dynamic!.columns) }
      : shown.type === 'lanes' ? laneMarks(object, tableLanes(rows, style, group!, shown)) : rowMarks(object, rows, style, shown, group);
    const name = frameTitleLine(dynamic!.name && shownTableName(dynamic!), object.w, nameSize, value => measure(value, nameSize, 700));
    if (!dynamic!.name || !name) return { box, marks, lanes: Boolean(shown) };
    return { box: { ...box, y: box.y - nameSpace, h: box.h + nameSpace }, lanes: Boolean(shown),
      marks: [...marks, { kind: 'text', x: object.x, baseline: object.y - nameRise, size: nameSize, weight: 700, color: ink, text: name, onPaper: true }] };
  }
}

function columnMarks(object: BoardObject, columns: readonly ({ kind: ColumnKind } | undefined)[]): TableMark[] {
  const { cells, inner } = layoutTable(object, { x: object.x, y: object.y, width: object.w, height: object.h });
  return cells.filter(cell => cell.row === 0).flatMap((cell): TableMark[] => {
    const side = Math.min(iconSide, cell.height - 4, cell.width / 3);
    if (side < 6) return [];
    const area = inner(cell), size = cell.font;
    const width = (value: string) => measure(value, size, cell.look.weight);
    const lines = plainCanvasLines(cell.shown, area, size * leading, width);
    const x = cell.x + cell.width - side - Math.min(iconGap, cell.padding);
    // Un titre long passe sous l’icône : elle descend alors dans le coin, ou s’efface s’il occupe toute la cellule.
    const free = cell.look.align !== 'right' && (cell.look.align === 'center' ? cell.x + (cell.width + width(lines[0] ?? '')) / 2 : area.x + width(lines[0] ?? '')) + 4 <= x;
    const low = cell.y + cell.height - side - 2;
    if (!(lines.length <= 1 && free) && low < area.y + lines.length * size * leading) return [];
    return [{ kind: 'icon', x, y: lines.length <= 1 && free ? cell.y + (cell.height - side) / 2 : low, side,
      color: cell.look.color ?? muted, path: kindIcons[columns[cell.column]?.kind ?? 'text'] }];
  });
}

/** Les colonnes débordent à l’écran et défilent : un fichier les montre toutes, réduites à la largeur du tableau. */
function laneMarks({ x, y, w, h }: BoardObject, lanes: ReturnType<typeof tableLanes>): { box: Box; marks: TableMark[] } {
  const gaps = laneGap * (lanes.length + 1);
  const scale = Math.min(1, w / (gaps + laneMinimum * lanes.length));
  const laneWidth = (w / scale - gaps) / lanes.length;
  const marks: TableMark[] = [];
  const box = (left: number, top: number, width: number, height: number) => ({ x: x + left * scale, y: y + top * scale, w: width * scale, h: height * scale });
  /** Écrit des lignes depuis `top` et rend leur hauteur. */
  const write = (value: string, left: number, top: number, width: number, size: number, weight: number, color: string) => {
    const lines = plainCanvasLines(value, { width, height: Infinity }, size * leading, line => measure(line, size, weight));
    lines.forEach((text, index) => marks.push({ kind: 'text', x: x + left * scale, baseline: y + (top + size * (leading * index + 1.02)) * scale, size: size * scale, weight, color, text }));
    return lines.length * size * leading;
  };
  let bottom = 0;
  lanes.forEach(({ label, cards }, index) => {
    const left = laneGap + index * (laneWidth + laneGap), width = laneWidth - lanePadding * 2;
    const back: TableMark = { kind: 'rect', ...box(left, laneGap, laneWidth, 0), radius: 8 * scale, fill: '#e9ebf3' };
    marks.push(back);
    let top = laneGap + lanePadding;
    const count = String(cards.length);
    marks.push({ kind: 'text', x: x + (left + laneWidth - lanePadding) * scale, baseline: y + (top + 14.3) * scale, size: 12 * scale, weight: 400, color: muted, text: count, end: true });
    top += write(label, left + lanePadding, top, width - measure(count, 12, 400) - 8, 14, 700, ink);
    for (const { title, details } of cards) {
      top += cardGap;
      const card: TableMark = { kind: 'rect', ...box(left + lanePadding, top, width, 0), radius: 6 * scale, fill: '#ffffff', stroke: '#d9dbe6' };
      marks.push(card);
      const start = top;
      top += cardPadding;
      top += write(title, left + lanePadding + cardPadding, top, width - cardPadding * 2, 14, 600, ink);
      if (details.length) top += 4 + write(details.join(' · '), left + lanePadding + cardPadding, top + 4, width - cardPadding * 2, 12, 400, muted);
      top += cardPadding;
      card.h = (top - start) * scale;
    }
    top += lanePadding;
    back.h = (top - laneGap) * scale;
    bottom = Math.max(bottom, top + laneGap);
  });
  const area = { x, y, w, h: Math.max(h, bottom * scale) };
  return { box: area, marks: [{ kind: 'rect', ...area, radius: 10, fill: '#f6f7fb', stroke: '#c9ccd8' }, ...marks] };
}

/** Une vue « Tableau » ajoutée : toutes ses lignes, réduites à la largeur du tableau. */
function rowMarks({ x, y, w, h }: BoardObject, rows: TableRows, style: TableStyle, view: TableView, group: number | undefined): { box: Box; marks: TableMark[] } {
  const columns = shownColumns(view, rows[0].length), natural = 160;
  const scale = Math.min(1, w / (natural * columns.length)), width = w / scale / columns.length, marks: TableMark[] = [];
  let top = 0;
  const line = (cells: readonly string[], weight: number, fill?: string) => {
    const texts = cells.map(cell => plainCanvasLines(cell, { width: (cells.length === 1 ? w / scale : width) - 20, height: Infinity }, 14 * leading, value => measure(value, 14, weight)));
    const height = 14 + Math.max(1, ...texts.map(({ length }) => length)) * 14 * leading, each = w / scale / cells.length;
    texts.forEach((lines, index) => {
      marks.push({ kind: 'rect', x: x + index * each * scale, y: y + top * scale, w: each * scale, h: height * scale, radius: 0, fill: fill ?? '#ffffff', stroke: '#d9dbe6' });
      lines.forEach((text, rank) => marks.push({ kind: 'text', x: x + (index * each + 10) * scale, baseline: y + (top + 7 + 14 * (leading * rank + 1.02)) * scale, size: 14 * scale, weight, color: ink, text }));
    });
    top += height;
  };
  line(columns.map(column => rows[0][column]), 650, '#f6f7fb');
  for (const { label, rows: lines } of viewGroups(rows, style, view, group)) {
    if (group !== undefined) line([`${label} (${lines.length})`], 650, '#e9ebf3');
    for (const row of lines) line(columns.map(column => style.dynamic?.columns[column]?.kind === 'date' ? shownDate(rows[row][column]) : rows[row][column]), 400);
  }
  const area = { x, y, w, h: Math.max(h, top * scale) };
  return { box: area, marks: [{ kind: 'rect', ...area, radius: 0, fill: '#ffffff', stroke: '#c9ccd8' }, ...marks] };
}

/** Ce qu’il y a derrière le nom : le corps opaque du tableau ne le porte pas, seulement ce qui est autour. */
export function paperUnderName({ id, x, y, w }: BoardObject, areas: readonly BoardObject[], paper: BoardPaper) {
  return paperUnder({ id, type: 'text', x, y: y - nameSpace, w: Math.min(w, 120), h: nameSpace }, areas, paper);
}

/** À l’écran, la vue « Colonnes » couvre tout ce qui est posé sur le tableau : dans un fichier aussi, elle se peint en dernier. */
export function lanesLast(ordered: BoardObject[], lanes?: ReadonlyMap<string, string>) {
  if (!lanes?.size) return ordered;
  const covers = new Set(ordered.filter(object => object.type === 'table' && exportedTable(object, lanes)?.lanes));
  return covers.size ? [...ordered.filter(object => !covers.has(object)), ...covers] : ordered;
}

export function drawExportedTable(target: CanvasRenderingContext2D, { marks }: ExportedTable, paper: BoardPaper, opacity = 1) {
  target.save();
  target.globalAlpha *= opacity;
  target.setLineDash([]);
  target.textBaseline = 'alphabetic';
  target.lineWidth = 1;
  for (const mark of marks) {
    if (mark.kind === 'rect') {
      target.beginPath();
      target.roundRect(mark.x, mark.y, mark.w, mark.h, mark.radius);
      target.fillStyle = mark.fill;
      target.fill();
      if (mark.stroke) { target.strokeStyle = mark.stroke; target.stroke(); }
    } else if (mark.kind === 'text') {
      target.font = `${mark.weight} ${mark.size}px ${exportedTableFont}`;
      target.textAlign = mark.end ? 'right' : 'left';
      target.fillStyle = mark.onPaper ? paper.ink ?? inkOnFill(paper.surface) : mark.color;
      withDirection(target, writesRightToLeft(mark.text) ? readsRightToLeft(mark.text) : undefined, () => target.fillText(mark.text, mark.x, mark.baseline));
    } else {
      target.save();
      target.translate(mark.x, mark.y);
      target.scale(mark.side / 24, mark.side / 24);
      target.lineWidth = 2;
      target.lineCap = target.lineJoin = 'round';
      target.strokeStyle = mark.color;
      target.stroke(new Path2D(mark.path));
      target.restore();
    }
  }
  target.restore();
}
