import { createTextMeasure } from './text-measure.ts';
import { bidiLevels, joinedPiece, lineAlign, readsRightToLeft, visualOrder, writesRightToLeft } from './bidi.ts';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import type { BoardObject } from './model';
import type { BoardPaper } from './board-background.ts';
import { type CellTextObject, automaticPassageInk, hasAutomaticInk, objectBodyFill, textStyle } from './canvas-object-style.ts';
import { fadeLongText } from './note-overflow.ts';
import { isBpmnShape } from './bpmn-shape.ts';
import { centersShapeLabel, shapeLabelArea, shapeLabelInset } from './shape-geometry.ts';
import { boardRichTextFontFamily, loadBoardRichTextFont, type BoardRichTextFontFamily } from './board-rich-text-fonts.ts';
import { boardRichTextLinks } from './board-rich-text-links.ts';
import { normalizeBoardRichTextLines, projectBoardRichTextLine, projectBoardRichTextList,
  type BoardRichTextLine, type BoardRichTextListParagraph, type BoardRichTextSegmentStyle } from './board-rich-text-layout.ts';
import { keepSigns } from './french-signs.ts';
import { drawLineMark, remember, writesText } from './distant-text.ts';
import { graphemes, longestFit, plainCanvasLines, visibleLines, wholeLines } from './plain-text-lines.ts';
import { maximumTextSize, minimumTextSize } from '../server/text-size.mjs';
import { fitsShapeText, smallestCommonWordSize, smallestShapeTextSize } from './shape-text-size.ts';
import { lineTokens, mayBreak, paintedText, wrapsBetweenCharacters, type WordBreaks } from './word-breaks.ts';
import { fitStickyTextSize, stickyTextBox, stickyTextFont, stickyTextLayout, stickyTextLeading,
  stickyUnitNote } from './sticky-text-layout.ts';

export { plainCanvasLines };

type Box = { x: number; y: number; width: number; height: number };
type Range = { start: number; end: number };
type Token = Range & { whitespace: boolean; boundaries: number[] };
/** `levels` : ordre d’affichage de chaque signe, seulement si le texte contient de l’arabe ou de l’hébreu. */
type Paragraph = Range & { segments: BoardRichTextLine['segments']; tokens: Token[]; list?: BoardRichTextListParagraph; levels?: Uint8Array; rtl?: boolean };
type Line = { paragraph: Paragraph; start: number; end: number; marker?: string };
/**
 * Les morceaux d’une ligne se suivent dans l’ordre du texte. Quand elle mêle deux sens, `order` les range de gauche à droite et `rtl` dit
 * lesquels s’écrivent de droite à gauche ; la ligne porte alors aussi le sens de son paragraphe.
 */
type PaintedSegment = BoardRichTextLine['segments'][number] & { rtl?: boolean };
type PaintedLine = { width: number; segments: PaintedSegment[] } & Range & { rtl?: boolean; order?: readonly number[];
  list?: { groupStart: number; indent: number; marker?: { text: string; x: number; width: number } } };

type Layout = {
  source: string; overflows: boolean; size: number; leading: number; baseline: number; ascent: number; descent: number; offset: number;
  align: 'left' | 'center' | 'right'; lines: PaintedLine[]; fallback: string;
  /** Alignement choisi par quelqu’un : une ligne écrite de droite à gauche ne passe pas à droite d’elle-même. */
  aligned: boolean;
  listWidths: ReadonlyMap<number, number>; markerStyle: BoardRichTextSegmentStyle;
};
export type RichCanvasTextLayout = Readonly<Layout>;

const boardFont = 'Inter, Segoe UI, sans-serif'; // hors traduction : police
const layouts = new Map<string, { format: BoardLabelTextFormat; key: string; layout: Layout }>();
const textMeasure = createTextMeasure();

export function clearRichCanvasLayouts() {
  layouts.clear();
}

export async function preloadRichCanvasFonts(formats: ReadonlyMap<string, BoardLabelTextFormat>) {
  const families = new Set<BoardRichTextFontFamily>();
  for (const { label } of formats.values()) {
    if (label.defaults?.family) families.add(label.defaults.family);
    for (const run of label.runs ?? []) if (run.family) families.add(run.family);
    if (families.size === 3) break;
  }
  await Promise.all([...families].flatMap(family => family === 'mono' ? [loadBoardRichTextFont(family)]
    : [loadBoardRichTextFont(family), loadBoardRichTextFont(family, { italic: true })]));
}

function canvasFont(style: BoardRichTextSegmentStyle, size: number, fallback: string) {
  return `${style.fontStyle} ${style.fontWeight} ${size}px ${style.family ? boardRichTextFontFamily(style.family) : fallback}`;
}

function tokenize(line: string, start: number): Token[] {
  const tokens: Token[] = [];
  let from = start;
  for (const piece of lineTokens(line)) {
    const to = from + piece.length;
    tokens.push({ start: from, end: to, whitespace: !/[^ \t]/u.test(piece),
      boundaries: [from, ...Array.from(graphemes.segment(piece), ({ index, segment }) => from + index + segment.length)] });
    from = to;
  }
  return tokens;
}

function wrapRichLines(source: string, paragraphs: Paragraph[], availableWidth: (paragraph: Paragraph) => number, limit: number,
  breakWords: WordBreaks, strandSigns: boolean, measure: (paragraph: Paragraph, start: number, end: number) => number) {
  const lines: Line[] = [];
  let complete = true;
  let breaksWord = false;
  let strandsSign = false;
  for (const paragraph of paragraphs) {
    if (lines.length === limit) return { lines, complete: false };
    const width = availableWidth(paragraph);
    if (width < 0) complete = false;
    let start = paragraph.start;
    let end = start;
    let marker = paragraph.list?.marker;
    const emit = () => {
      lines.push({ paragraph, start, end: start + source.slice(start, end).trimEnd().length, marker });
      marker = undefined;
    };
    const tokens = keepSigns(paragraph.tokens, token => source.slice(token.start, token.end), (word, space, sign) => {
      if (measure(paragraph, word.start, sign.end) > width) { strandsSign = true; return undefined; }
      return { start: word.start, end: sign.end, whitespace: false, boundaries: [...word.boundaries, ...space.boundaries.slice(1), ...sign.boundaries.slice(1)] };
    });
    if (strandsSign && !strandSigns) return { lines, complete: false };
    for (let index = 0; index < tokens.length; index++) {
      const first = index;
      const taken = longestFit(tokens.length - first, count => measure(paragraph, start, tokens[first + count - 1].end) <= width);
      if (taken) end = tokens[first + taken - 1].end;
      index += taken;
      if (index === tokens.length) break;
      const { start: from, end: to, whitespace, boundaries } = tokens[index];
      if (source.slice(start, end).trimEnd()) {
        emit();
        if (lines.length === limit) return { lines, complete: false };
      }
      start = end = whitespace ? to : from;
      if (start === to) continue;
      if (measure(paragraph, from, to) <= width) { end = to; continue; }
      const splitsWord = !wrapsBetweenCharacters(source.slice(from, to));
      if (splitsWord && !mayBreak(source.slice(from, to), breakWords)) return { lines, complete: false };
      breaksWord ||= splitsWord;
      const last = boundaries.length - 1;
      for (let at = 0; at < last;) {
        if (at) {
          emit();
          if (lines.length === limit) return { lines, complete: false };
          start = boundaries[at];
        }
        const count = Math.max(1, longestFit(last - at, size => measure(paragraph, start, boundaries[at + size]) <= width));
        // Un signe plus large que la note, seul sur sa ligne : il dépasse.
        if (count === 1 && measure(paragraph, boundaries[at], boundaries[at + 1]) > width) complete = false;
        at += count;
        end = boundaries[at];
      }
    }
    emit();
  }
  return { lines, complete, breaksWord, strandsSign };
}

let plainFormat: BoardLabelTextFormat | undefined;
/** Format neutre qui confie un libellé simple au même moteur que le texte enrichi. */
export function plainLabelFormat(text: string): BoardLabelTextFormat {
  if (plainFormat?.label.basis !== text) plainFormat = { version: 1, label: { basis: text } };
  return plainFormat!;
}

export function plainCanvasBaseline(size: number, leading: number, bounds?: Pick<TextMetrics, 'fontBoundingBoxAscent' | 'fontBoundingBoxDescent'>) {
  const ascent = Math.max(size * 0.8, bounds?.fontBoundingBoxAscent ?? 0), descent = Math.max(size * 0.2, bounds?.fontBoundingBoxDescent ?? 0);
  return ascent + (leading - ascent - descent) / 2;
}

const scaledLayouts = new WeakMap<Layout, { scale: number; layout: Layout }>();

function scaledLayout(layout: Layout, scale: number): Layout {
  const last = scaledLayouts.get(layout);
  if (last?.scale === scale) return last.layout;
  const next: Layout = { ...layout, size: layout.size * scale, leading: layout.leading * scale, baseline: layout.baseline * scale,
    ascent: layout.ascent * scale, descent: layout.descent * scale, offset: layout.offset * scale,
    markerStyle: { ...layout.markerStyle, fontSize: layout.markerStyle.fontSize * scale },
    listWidths: new Map([...layout.listWidths].map(([group, width]) => [group, width * scale])),
    lines: layout.lines.map(({ list, ...line }) => ({ ...line, width: line.width * scale,
      segments: line.segments.map(segment => ({ ...segment, x: segment.x * scale, width: segment.width * scale,
        style: { ...segment.style, fontSize: segment.style.fontSize * scale } })),
      ...(list && { list: { ...list, indent: list.indent * scale, ...(list.marker && { marker: { ...list.marker, x: list.marker.x * scale, width: list.marker.width * scale } }) } }) })) };
  scaledLayouts.set(layout, { scale, layout: next });
  return next;
}

/** `whole` : toutes les lignes, même celles que l’objet n’a pas la place de montrer. */
function richCanvasLayout(object: BoardObject, source: string, format: BoardLabelTextFormat, box: Box, ink: string, paper?: BoardPaper, whole = false): Layout {
  // Même règle que le texte simple : une note « Auto » se compose à une seule échelle.
  const { note, scale } = object.type === 'sticky' ? stickyUnitNote(object) : { note: object, scale: 1 };
  if (scale !== 1) {
    const { width, height } = stickyTextBox(note);
    return scaledLayout(richCanvasLayout(note, source, format, { x: 0, y: 0, width, height }, ink, paper, whole), scale);
  }
  const sticky = object.type === 'sticky';
  const fallback = sticky ? stickyTextFont : boardFont;
  const { cellWeight } = object as CellTextObject;
  const base = { ...textStyle(object, isBpmnShape(object.shape)), normalWeight: cellWeight === undefined ? 550 : 400, ...(cellWeight !== undefined && { fontWeight: cellWeight }), textColor: ink, automaticColor: automaticPassageInk(object, ink, paper),
    automatic: hasAutomaticInk(object) };
  const key = JSON.stringify([object.type, box.width, box.height, object.fontSize, base.fontSize, base.fontWeight, base.fontStyle, base.textAlign, ink, base.automaticColor, base.automatic, object.textAlign]);
  const last = layouts.get(object.id);
  if (last?.format === format && last.key === key && last.layout.source === source) return last.layout;

  const list = projectBoardRichTextList(source, format.label);
  const markerStyle: BoardRichTextSegmentStyle = {
    family: format.label.defaults?.family, fontSize: base.fontSize, fontStyle: base.fontStyle, fontWeight: base.fontWeight,
    color: base.textColor, underline: false, strikethrough: false,
  };
  const bidi = writesRightToLeft(source);
  const paragraphs: Paragraph[] = [];
  let start = 0;
  for (const line of source.split('\n')) {
    const end = start + line.length;
    const projection = projectBoardRichTextLine(source, format.label, { start, end }, base, () => 0);
    paragraphs.push({ start, end, segments: projection?.segments ?? [], tokens: tokenize(line, start), list: list.get(start),
      ...(bidi && { rtl: readsRightToLeft(line), levels: bidiLevels(line) }) });
    start = end + 1;
  }
  const context = textMeasure();
  let activeFont = '';
  function selectFont(style: BoardRichTextSegmentStyle, size: number) {
    const font = canvasFont(style, size, fallback);
    if (context && activeFont !== font) { context.font = font; activeFont = font; }
  }
  function measureText(text: string, style: BoardRichTextSegmentStyle, size: number) {
    selectFont(style, size);
    return context?.measureText(text).width ?? [...text].length * size * 0.55;
  }
  function measure(from: number, to: number, style: BoardRichTextSegmentStyle, size: number, last = true) {
    const text = bidi ? joinedPiece(source, from, to) : source.slice(from, to);
    return measureText(last ? paintedText(text) : text.replaceAll('\t', '    '), style, size);
  }
  const ratio = sticky ? stickyTextLeading : 1.35;
  const visible = (size: number) => sticky ? Math.max(1, Math.floor(box.height / (size * ratio))) : visibleLines(box.height, size * ratio);
  function wrap(size: number, breakWords: WordBreaks = true, strandSigns = true, limit = visible(size)) {
    const gap = size * .35;
    const steps = new Map<number, number>();
    const markerWidths = new Map<string, number>();
    function markerWidth(marker: string) {
      let width = markerWidths.get(marker);
      if (width === undefined) {
        width = measureText(marker, markerStyle, size);
        markerWidths.set(marker, width);
      }
      return width;
    }
    for (const { groupStart, kind, marker } of list.values()) {
      if (!marker) continue;
      // The list limit is 64 items. Reserve a two-digit slot before the counter reaches ten.
      const step = Math.max(size * 1.1, gap + markerWidth(marker), kind === 'ordered' ? gap + markerWidth('88.') : 0);
      steps.set(groupStart, Math.max(steps.get(groupStart) ?? 0, step));
    }
    const indent = (item: BoardRichTextListParagraph) => {
      const markerGutter = steps.get(item.groupStart) ?? 0;
      return markerGutter + (item.depth - 1) * Math.min(markerGutter, size * 0.9);
    };
    const wrapping = wrapRichLines(source, paragraphs, paragraph => box.width - (paragraph.list ? indent(paragraph.list) : 0),
      limit, breakWords, strandSigns,
      (paragraph, from, to) => paragraph.segments.reduce((width, segment) => {
        const start = Math.max(from, segment.start), end = Math.min(to, segment.end);
        return start < end ? width + measure(start, end, segment.style, size, end === to) : width;
      }, 0));
    return { ...wrapping, indent, markerWidth, gap };
  }

  const fitText = list.size && !source.trim() ? '•' : source;
  // Des passages en gras ou une liste prennent plus de place que le texte simple.
  function fitShapeText() {
    let fitted = base.fontSize;
    if (!fitsShapeText(object)) return fitted;
    const shows = (size: number, breakWords: WordBreaks) => {
      const { lines, complete } = wrap(size, breakWords);
      return complete && lines.length <= wholeLines(box.height, size * ratio);
    };
    while (fitted > smallestShapeTextSize && !shows(fitted, true)) fitted = Math.max(smallestShapeTextSize, fitted - 1);
    for (let whole = fitted; whole >= smallestCommonWordSize; whole -= 1) if (shows(whole, 'long')) return whole;
    return fitted;
  }
  const size = sticky ? fitStickyTextSize(fitText, object, box.width, box.height, wrap) : fitShapeText();
  const leading = size * ratio;
  const wrapping = size > 0 && box.width > 0 && box.height > 0 ? wrap(size, true, true, whole ? Infinity : undefined) : undefined;
  let ascent = size * 0.8, descent = size * 0.2;
  const seen = new Set<string>();
  function accountForActiveFont() {
    if (!context || seen.has(activeFont)) return;
    seen.add(activeFont);
    const bounds = context.measureText('Égj'); // hors traduction : mesure de la police
    ascent = Math.max(ascent, bounds.fontBoundingBoxAscent ?? size * 0.8);
    descent = Math.max(descent, bounds.fontBoundingBoxDescent ?? size * 0.2);
  }
  const listWidths = new Map<number, number>();
  const placed = wrapping?.lines.map(({ start, end, paragraph, marker }, index, lines): PaintedLine => {
    // Les espaces d’un retour automatique appartiennent à la ligne qui précède.
    const next = lines[index + 1];
    const range = { start, end: next?.paragraph === paragraph ? next.start : paragraph.end };
    let width = 0;
    const segments = paragraph.segments.flatMap(segment => {
      const from = Math.max(start, segment.start), to = Math.min(end, segment.end);
      if (from >= to) return [];
      const style = { ...segment.style, fontSize: size };
      const advance = measure(from, to, style, size, to === end);
      accountForActiveFont();
      const result = { start: from, end: to, style, x: width, width: advance };
      width += advance;
      return [result];
    });
    const directed = paragraph.levels && directedSegments(segments, paragraph, (from, to, style) => measure(from, to, style, size, to === end));
    if (directed) width = directed.width;
    const written = directed ?? { width, segments };
    if (!paragraph.list) return { ...range, ...written };
    const { groupStart } = paragraph.list;
    const indent = wrapping.indent(paragraph.list);
    listWidths.set(groupStart, Math.max(listWidths.get(groupStart) ?? 0, indent + width));
    const item: NonNullable<PaintedLine['list']> = { groupStart, indent };
    if (marker) {
      selectFont(markerStyle, size);
      accountForActiveFont();
      item.marker = { text: marker, x: indent - wrapping.gap - wrapping.markerWidth(marker), width: wrapping.markerWidth(marker) };
    }
    return { ...range, ...written, list: item };
  }) ?? [];
  const layout = { source, lines: placed, overflows: (sticky || centersShapeLabel(object)) && wrapping?.complete === false, size, leading, ascent, descent, align: base.textAlign, aligned: object.textAlign !== undefined, fallback, listWidths, markerStyle,
    offset: (sticky ? wrapping?.complete : centersShapeLabel(object)) ? Math.max(0, (box.height - placed.length * leading) / 2) : 0,
    baseline: ascent + (leading - ascent - descent) / 2 };
  remember(layouts, object.id, { format, key, layout }, 4096);
  return layout;
}

/** Coupe les passages d’une ligne là où le sens change, puis leur donne leur place de gauche à droite. */
function directedSegments(styled: readonly PaintedSegment[], { start, levels, rtl }: Paragraph, measure: (from: number, to: number, style: BoardRichTextSegmentStyle) => number) {
  const segments: PaintedSegment[] = [], ranks: number[] = [];
  for (const { start: from, end: to, style } of styled) for (let at = from; at < to;) {
    const level = levels![at - start];
    let end = at + 1;
    while (end < to && levels![end - start] === level) end++;
    segments.push({ start: at, end, style, x: 0, width: measure(at, end, style), rtl: level % 2 === 1 });
    ranks.push(level);
    at = end;
  }
  const order = visualOrder(ranks);
  let width = 0;
  for (const index of order) {
    segments[index].x = width;
    width += segments[index].width;
  }
  return { width, segments, order, rtl: Boolean(rtl) };
}

/** Mise en page du libellé d’une note, avec ou sans mise en forme. */
function stickyLabel(object: BoardObject, format?: BoardLabelTextFormat) {
  const source = normalizeBoardRichTextLines(object.text ?? '');
  if (format && format.label.basis === source) {
    const { width, height } = stickyTextBox(object);
    return richCanvasLayout(object, source, format, { x: 0, y: 0, width, height }, textStyle(object).textColor);
  }
  return stickyTextLayout(object);
}

/** Taille peinte du libellé d’une forme, mise en forme comprise. */
export function shapeLabelFontSize(object: BoardObject, format?: BoardLabelTextFormat) {
  const { fontSize, padding, textColor } = textStyle(object);
  const source = normalizeBoardRichTextLines(object.text ?? '');
  if (!format || format.label.basis !== source || !fitsShapeText(object)) return fontSize;
  const area = shapeLabelArea(object);
  const inset = shapeLabelInset(area, padding);
  return richCanvasLayout(object, source, format, { x: 0, y: 0, width: area.box.w - inset * 2, height: area.box.h - inset * 2 }, textColor).size;
}

export function stickyLabelFontSize(object: BoardObject, format?: BoardLabelTextFormat) {
  return stickyLabel(object, format).size;
}

/** Une partie du texte ne se voit pas : la note est trop petite pour la taille choisie. */
export function stickyLabelOverflows(object: BoardObject, format?: BoardLabelTextFormat) {
  return Boolean(object.text?.trim()) && stickyLabel(object, format).overflows;
}

/** Tout le texte se voit, jambages compris, sans mot coupé entre deux lignes ni signe resté seul sur la dernière. */
export function labelIsWhole(object: BoardObject, format?: BoardLabelTextFormat) {
  if (!object.text?.trim()) return true;
  const source = normalizeBoardRichTextLines(object.text);
  const layout = object.type === 'sticky' ? stickyLabel(object, format) : shapeLayout(object, source, format);
  const { overflows, lines, offset, leading, baseline, size } = layout;
  if (overflows) return false;
  if (object.type !== 'text') {
    // Le dessin s’arrête au bord de la boîte : une ligne dont la base tient peut encore y perdre le bas de ses lettres.
    const room = object.type === 'sticky' ? stickyTextBox(object).height : shapeRoom(object).height;
    if (offset + (lines.length - 1) * leading + baseline + size * 0.22 > room + 0.5) return false;
  }
  let read = 0, places: Set<number> | undefined;
  return lines.every((line, index) => {
    const shown = (typeof line === 'string' ? line : source.slice(line.start, line.end)).trim();
    const start = source.indexOf(shown, read);
    if (start < 0) return true;
    read = start + shown.length;
    if (!index || /[\n\r]/u.test(source.slice(source.slice(0, start).trimEnd().length, start))) return true;
    if (/^[^\p{L}\p{N}]{1,2}$/u.test(shown)) return false;
    if (/\s/u.test(source[start - 1] ?? ' ')) return true;
    // Une langue sans espace, un trait d’union, une adresse : seules comptent les coupures que Canevif fait lui-même entre deux mots.
    if (!places) {
      places = new Set();
      let at = 0;
      for (const paragraph of source.split('\n')) { for (const token of lineTokens(paragraph)) { places.add(at); at += token.length; } at += 1; }
    }
    return places.has(start) || wrapsBetweenCharacters(source[start - 1] + shown[0]);
  });
}

function shapeRoom(object: BoardObject) {
  const { padding } = textStyle(object), { box } = shapeLabelArea(object), inset = shapeLabelInset(shapeLabelArea(object), padding);
  return { width: box.w - inset * 2, height: box.h - inset * 2 };
}

function shapeLayout(object: BoardObject, source: string, format?: BoardLabelTextFormat) {
  const { padding, textColor } = textStyle(object), area = object.type === 'text' ? undefined : shapeLabelArea(object), inset = area ? shapeLabelInset(area, padding) : padding;
  const { w, h } = area?.box ?? object;
  return richCanvasLayout(object, source, format?.label.basis === source ? format : plainLabelFormat(source), { x: 0, y: 0, width: w - inset * 2, height: area ? h - inset * 2 : Infinity }, textColor);
}

/** Distance du haut d’un texte libre à sa première ligne d’écriture. */
export function textBaseline(object: BoardObject, format?: BoardLabelTextFormat) {
  return textStyle(object).padding + shapeLayout(object, normalizeBoardRichTextLines(object.text ?? ''), format).baseline;
}

/** Une partie du texte d’une forme ne se voit pas : la forme est trop petite pour la taille choisie. */
export function shapeLabelOverflows(object: BoardObject, format?: BoardLabelTextFormat) {
  if (!object.text?.trim()) return false;
  const { padding, textColor } = textStyle(object);
  const source = normalizeBoardRichTextLines(object.text);
  const area = shapeLabelArea(object), inset = shapeLabelInset(area, padding);
  return richCanvasLayout(object, source, format?.label.basis === source ? format : plainLabelFormat(source),
    { x: 0, y: 0, width: area.box.w - inset * 2, height: area.box.h - inset * 2 }, textColor).overflows;
}

/**
 * Taille en nombre que garde le texte d’un post-it « Auto » devenu forme ou paragraphe : celle qui se voit, réduite si l’objet d’arrivée
 * lui laisse un peu moins de place. Indéfinie quand rien de proche ne tient : il prend alors sa propre taille.
 */
export function convertedTextSize(note: BoardObject, change: Pick<BoardObject, 'type' | 'shape' | 'figure'>, format?: BoardLabelTextFormat) {
  if (note.type !== 'sticky' || note.fontSize !== undefined || !note.text?.trim()) return;
  // Un libellé écrit hors de sa forme garde la taille ordinaire de ces libellés.
  if (change.type !== 'text' && !centersShapeLabel({ ...note, shape: undefined, ...change })) return;
  const shown = stickyLabelFontSize(note, format);
  const smallest = Math.max(minimumTextSize, shown * 0.6);
  for (let fontSize = Math.min(maximumTextSize, Math.round(shown)); fontSize >= smallest; fontSize -= 1) {
    const next = { ...note, shape: undefined, ...change, id: `${note.id}:converti`, fontSize, textAlign: 'center' as const };
    if (change.type === 'text' ? fittedTextHeight(next, format) <= next.h : !shapeLabelOverflows(next, format)) return fontSize;
  }
}

/** Un nœud redimensionné à la main garde la largeur choisie et s’arrête à son texte : sa lettre ne rétrécit pas. */
export function resizedMindMapNode(object: BoardObject, format: BoardLabelTextFormat | null | undefined, size: Pick<BoardObject, 'w' | 'h'>) {
  return fittedMindMapNode(object, format, size, Math.max(size.w, narrowestMindMapText));
}

/** Hauteur d’un bloc de texte autonome pour ce nombre de lignes. */
export function textBoxHeight(object: BoardObject, lines: number) {
  const { fontSize, padding } = textStyle(object);
  return Math.ceil(Math.max(1, lines) * fontSize * 1.35 + padding * 2);
}

/** Hauteur qui montre tout le contenu d’un texte autonome à sa largeur actuelle. */
export function fittedTextHeight(object: BoardObject, format?: BoardLabelTextFormat | null) {
  const source = normalizeBoardRichTextLines(object.text ?? '');
  const { padding, textColor } = textStyle(object);
  return textBoxHeight(object, richCanvasLayout(object, source, format?.label.basis === source ? format : plainLabelFormat(source),
    { x: 0, y: 0, width: object.w - padding * 2, height: Infinity }, textColor).lines.length);
}

/** Textes ouverts plus longs que leur objet : la partie montrée suit le curseur. */
const openedLayouts = new WeakMap<BoardObject, Layout>();

/** Fait défiler le texte ouvert de cet objet pour que la ligne du curseur se voie. `first` : première ligne montrée jusqu’ici. Rend la nouvelle. */
export function followCaret(object: BoardObject, text: string, format: BoardLabelTextFormat, box: Box, ink: string, paper: BoardPaper | undefined,
  { first, caret }: { first: number; caret?: number }) {
  const source = normalizeBoardRichTextLines(text);
  if (format.label.basis !== source) return;
  const full = richCanvasLayout({ ...object, id: `${object.id}:ouvert` }, source, format, box, ink, paper, true);
  const shown = Math.max(1, Math.floor(box.height / full.leading + 1e-6));
  if (caret !== undefined) {
    const line = lineAt(full, caret);
    first = Math.max(Math.min(first, line), line - shown + 1);
  }
  first = Math.max(0, Math.min(first, full.lines.length - shown));
  const layout: Layout = { ...full, offset: -first * full.leading, overflows: false };
  openedLayouts.set(object, layout);
  return { layout, first };
}

export function readRichCanvasTextLayout(object: BoardObject, text: string, format: BoardLabelTextFormat, box: Box, ink: string, paper?: BoardPaper) {
  const opened = openedLayouts.get(object);
  if (opened) return opened;
  const source = normalizeBoardRichTextLines(text);
  return format.label.basis === source ? richCanvasLayout(object, source, format, box, ink, paper) : undefined;
}

type RichCanvasTextPainter = {
  /** Fond des passages surlignés, peint avant tout le texte. */
  highlight?: (area: Box, color: string) => void;
  /** `x` : bord gauche, quel que soit le sens. `rtl` n’est donné que dans un texte qui contient de l’arabe ou de l’hébreu. */
  text?: (value: string, x: number, baseline: number, style: BoardRichTextSegmentStyle, rtl?: boolean) => void;
  rule?: (x: number, y: number, width: number, height: number, color: string) => void;
  link?: (fragment: Range, measuredBox: Box) => void;
};

const bodyWidth = (layout: Layout, line: PaintedLine) => line.list ? layout.listWidths.get(line.list.groupStart) ?? line.width : line.width;

function lineLeft(layout: Layout, box: Box, line: PaintedLine) {
  const body = bodyWidth(layout, line);
  const spareWidth = line.list ? Math.max(0, box.width - body) : box.width - body;
  const align = lineAlign(layout.align, layout.aligned ? layout.align : undefined, line.rtl);
  return box.x + (align === 'center' ? spareWidth / 2 : align === 'right' ? spareWidth : 0);
}

/** Bord gauche des mots d’une ligne : après sa puce, ou avant elle quand la ligne se lit de droite à gauche. */
function wordsLeft(layout: Layout, box: Box, line: PaintedLine) {
  const left = lineLeft(layout, box, line);
  return line.list ? left + (line.rtl ? bodyWidth(layout, line) - line.list.indent - line.width : line.list.indent) : left;
}

/** Fonds surlignés, ligne par ligne ; deux passages voisins de même couleur n’en font qu’un, sans couture. */
function visitHighlights(layout: Layout, box: Box, paint: NonNullable<RichCanvasTextPainter['highlight']>) {
  for (const [index, line] of layout.lines.entries()) {
    const { left, top } = lineBox(layout, box, index);
    const baseline = top + layout.baseline;
    const y = Math.max(top, baseline - layout.ascent);
    const height = Math.min(top + layout.leading, baseline + layout.descent) - y;
    let start = 0, end = 0, color: string | undefined;
    const flush = () => { if (color && end > start) paint({ x: left + start, y, width: end - start, height }, color); };
    for (const { x, width, style } of line.order ? line.order.map(rank => line.segments[rank]) : line.segments) {
      if (style.highlight !== color) { flush(); start = x; color = style.highlight; }
      end = x + width;
    }
    flush();
  }
}

export function visitRichCanvasText(layout: Layout, box: Box, painter: RichCanvasTextPainter) {
  if (painter.highlight) visitHighlights(layout, box, painter.highlight);
  const thickness = Math.max(.5, layout.size * .065);
  for (const [index, line] of layout.lines.entries()) {
    const lineTop = box.y + layout.offset + index * layout.leading;
    const baseline = lineTop + layout.baseline;
    if (line.list?.marker) {
      const { text, x, width } = line.list.marker, left = lineLeft(layout, box, line);
      painter.text?.(text, line.rtl ? left + bodyWidth(layout, line) - x - width : left + x, baseline, layout.markerStyle, line.rtl);
    }
    const textLeft = wordsLeft(layout, box, line);
    // Keep each target in its own line even when a font's bounds extend into adjacent lines.
    const top = Math.max(lineTop, baseline - layout.ascent);
    const bottom = Math.min(lineTop + layout.leading, baseline + layout.descent);
    for (const { start, end, x, width, style, rtl } of line.segments) {
      const left = textLeft + x;
      const words = line.order ? joinedPiece(layout.source, start, end) : layout.source.slice(start, end);
      painter.text?.(end === line.segments.at(-1)!.end ? paintedText(words) : words.replaceAll('\t', '    '), left, baseline, style, rtl);
      if (style.underline || style.link) painter.rule?.(left, baseline + layout.size * .09, width, thickness, style.color);
      if (style.strikethrough) painter.rule?.(left, baseline - layout.size * .3, width, thickness, style.color);
      if (style.link) painter.link?.({ start, end }, { x: left, y: top, width, height: bottom - top });
    }
  }
}

function measuredAdvance(layout: Layout, start: number, end: number, style: BoardRichTextSegmentStyle) {
  const text = paintedText(writesRightToLeft(layout.source.slice(start, end)) ? joinedPiece(layout.source, start, end) : layout.source.slice(start, end));
  const context = text ? textMeasure() : null;
  if (!context) return text.length * layout.size * 0.55;
  context.font = canvasFont(style, layout.size, layout.fallback);
  return context.measureText(text).width;
}

/** Abscisse d’un point d’insertion depuis le début du texte de sa ligne. */
function advanceTo(layout: Layout, line: PaintedLine, offset: number) {
  const segment = line.segments.find(({ end }) => offset <= end);
  if (segment) {
    const advance = offset > segment.start ? measuredAdvance(layout, segment.start, offset, segment.style) : 0;
    return segment.rtl ? segment.x + segment.width - advance : segment.x + advance;
  }
  const last = line.segments.at(-1);
  // Les espaces de fin ne sont pas peints, mais le curseur les suit, du côté où la ligne se termine.
  const blank = measuredAdvance(layout, last?.end ?? line.start, offset, last?.style ?? layout.markerStyle);
  return line.rtl ? -blank : line.width + blank;
}

function lineAt(layout: Layout, offset: number) {
  let index = layout.lines.length - 1;
  while (index > 0 && layout.lines[index].start > offset) index -= 1;
  return index;
}

function lineBox(layout: Layout, box: Box, index: number) {
  const line = layout.lines[index];
  return { left: wordsLeft(layout, box, line), top: box.y + layout.offset + index * layout.leading };
}

/** Curseur de saisie dans la zone du libellé, à l’endroit exact du texte peint. */
export function richCanvasCaret(layout: RichCanvasTextLayout, box: Box, offset: number) {
  if (!layout.lines.length) return;
  const index = lineAt(layout, offset);
  const { left, top } = lineBox(layout, box, index);
  const x = Math.min(left + advanceTo(layout, layout.lines[index], offset), box.x + box.width);
  return { x: layout.lines[index].rtl ? Math.max(x, box.x) : x, y: top, height: layout.leading, index };
}

export function richCanvasSelectionBoxes(layout: RichCanvasTextLayout, box: Box, { start, end }: Range): Box[] {
  const boxes: Box[] = [];
  for (const [index, line] of layout.lines.entries()) {
    const from = Math.max(start, line.start), to = Math.min(end, line.end);
    if (from > to || (from === to && !(end > line.end && start <= line.end))) continue;
    const { left, top } = lineBox(layout, box, index);
    if (line.order) { boxes.push(...directedSelection(layout, box, line, { start, end }, layout.lines[index + 1]?.start !== line.end, left, top)); continue; }
    const x = left + advanceTo(layout, line, from);
    // Une ligne vide ou un retour sélectionné reste visible.
    const breaks = end > line.end && layout.lines[index + 1]?.start !== line.end ? layout.size * 0.3 : 0;
    const right = Math.min(box.x + box.width, left + advanceTo(layout, line, to) + breaks);
    if (right > x) boxes.push({ x, y: top, width: right - x, height: layout.leading });
  }
  return boxes;
}

/** Passage choisi dans une ligne qui mêle deux sens : ses signes peuvent s’y montrer en plusieurs morceaux. */
function directedSelection(layout: Layout, box: Box, line: PaintedLine, { start, end }: Range, returns: boolean, left: number, top: number): Box[] {
  const spans: [number, number][] = [];
  const add = (from: number, to: number) => { if (from !== to) spans.push([Math.min(from, to), Math.max(from, to)]); };
  for (const { start: first, end: last, style, x, width, rtl } of line.order!.map(rank => line.segments[rank])) {
    const from = Math.max(start, first), to = Math.min(end, last);
    if (from >= to) continue;
    const [before, after] = [from, to].map(at => at === first ? 0 : at === last ? width : measuredAdvance(layout, first, at, style));
    add(rtl ? x + width - before : x + before, rtl ? x + width - after : x + after);
  }
  // Espaces de fin, puis retour à la ligne choisi : du côté où la ligne se termine.
  const written = line.segments.at(-1)?.end ?? line.start;
  const blank = (offset: number) => offset > written ? advanceTo(layout, line, offset) : line.rtl ? 0 : line.width;
  if (end > written) add(blank(start), blank(Math.min(end, line.end)));
  if (end > line.end && returns) add(blank(line.end), blank(line.end) + layout.size * 0.3 * (line.rtl ? -1 : 1));
  const boxes: Box[] = [];
  let last: Box | undefined;
  for (const [from, to] of spans.sort(([a], [b]) => a - b)) {
    const x = Math.max(box.x, left + from), right = Math.min(box.x + box.width, left + to);
    if (right <= x) continue;
    if (last && x - (last.x + last.width) < 0.01) last.width = Math.max(last.width, right - last.x);
    else boxes.push(last = { x, y: top, width: right - x, height: layout.leading });
  }
  return boxes;
}

function lineEnd(layout: Layout, index: number) {
  const { start, end } = layout.lines[index];
  // La fin d’un retour automatique se confond avec le début de la ligne suivante.
  if (layout.lines[index + 1]?.start !== end || end === start) return end;
  return graphemes.segment(layout.source).containing(end - 1)?.index ?? end;
}

function offsetInLine(layout: Layout, box: Box, index: number, x: number) {
  const line = layout.lines[index];
  const last = lineEnd(layout, index);
  const target = x - lineBox(layout, box, index).left;
  if (line.order) return directedOffset(layout, line, last, target);
  let before = 0, offset = line.start;
  for (const { index: at, segment } of graphemes.segment(layout.source.slice(line.start, last))) {
    const next = line.start + at + segment.length;
    const after = advanceTo(layout, line, next);
    if (target < (before + after) / 2) return offset;
    before = after;
    offset = next;
  }
  return offset;
}

/** Place du curseur la plus proche de ce point, dans une ligne qui mêle deux sens. */
function directedOffset(layout: Layout, line: PaintedLine, last: number, target: number) {
  const written = line.segments.at(-1)?.end ?? line.start;
  // Au-delà des mots, du côté où la ligne se termine : après ses espaces.
  if (line.rtl ? target <= 0 : target >= line.width) return Math.max(written, last);
  let nearest = line.start, gap = Infinity;
  for (const { start, end, style, x, width, rtl } of line.segments) {
    // Un morceau que le point ne touche pas ne compte que par ses bords.
    const away = Math.max(x - target, target - x - width, 0);
    if (away >= gap) continue;
    let before = 0;
    for (const { index, segment } of graphemes.segment(layout.source.slice(start, end))) {
      const from = start + index, to = from + segment.length;
      const after = to === end ? width : measuredAdvance(layout, start, to, style);
      for (const [offset, advance] of [[from, before], [to, after]]) {
        const distance = Math.abs(target - (rtl ? x + width - advance : x + advance));
        if (distance < gap) { gap = distance; nearest = offset; }
      }
      before = after;
    }
  }
  return Math.min(nearest, last);
}

export function richCanvasOffsetAt(layout: RichCanvasTextLayout, box: Box, point: { x: number; y: number }) {
  if (!layout.lines.length) return 0;
  const index = Math.floor((point.y - box.y - layout.offset) / layout.leading);
  return offsetInLine(layout, box, Math.max(0, Math.min(layout.lines.length - 1, index)), point.x);
}

/** Déplacements qui suivent les lignes affichées ; `goal` garde la colonne d’une ligne à l’autre. */
export function moveRichCanvasCaret(layout: RichCanvasTextLayout, box: Box, offset: number,
  key: 'ArrowUp' | 'ArrowDown' | 'Home' | 'End', goal?: number): { offset: number; goal?: number } {
  const caret = richCanvasCaret(layout, box, offset);
  if (!caret) return { offset };
  if (key === 'Home') return { offset: layout.lines[caret.index].start };
  if (key === 'End') return { offset: lineEnd(layout, caret.index) };
  const x = goal ?? caret.x;
  const index = caret.index + (key === 'ArrowUp' ? -1 : 1);
  if (index < 0) return { offset: 0, goal: x };
  if (index >= layout.lines.length) return { offset: layout.source.length, goal: x };
  return { offset: offsetInLine(layout, box, index, x), goal: x };
}

/** Un lien trop petit pour être lu ne s’ouvre pas. */
function richCanvasLinksReachable(object: BoardObject, layout: Layout, zoom: number) {
  return layout.size * zoom >= (object.type === 'sticky' ? 4 : 7) && layout.lines.length > 0;
}

type TextLink = ReturnType<typeof boardRichTextLinks>[number];
export type RichCanvasTextLinkRegion = TextLink & { box: Box; fragmentStart: number; fragmentEnd: number };

/** Measures painted text in the caller's unrotated label box, leaving scene visibility to the caller. */
export function readRichCanvasTextLinkRegions(object: BoardObject, text: string,
  format: BoardLabelTextFormat, box: Box, ink: string, zoom: number): RichCanvasTextLinkRegion[] {
  const links = boardRichTextLinks(text, format);
  if (!links.length) return [];
  const layout = readRichCanvasTextLayout(object, text, format, box, ink);
  if (!layout || !richCanvasLinksReachable(object, layout, zoom)) return [];

  const regions: RichCanvasTextLinkRegion[] = [];
  let index = 0;
  visitRichCanvasText(layout, box, {
    link({ start, end }, measured) {
      while (links[index] && links[index].end <= start) index += 1; // Les morceaux d’une ligne se suivent dans l’ordre du texte.
      const link = links[index];
      if (!link || link.start > start || link.end < end) return;
      const x = Math.max(box.x, measured.x), y = Math.max(box.y, measured.y);
      const right = Math.min(box.x + box.width, measured.x + measured.width);
      const bottom = Math.min(box.y + box.height, measured.y + measured.height);
      if (x >= right || y >= bottom) return;
      regions.push({ ...link, box: { x, y, width: right - x, height: bottom - y }, fragmentStart: start, fragmentEnd: end });
    },
  });
  return regions;
}

export function drawRichCanvasText(context: CanvasRenderingContext2D, object: BoardObject, text: string,
  format: BoardLabelTextFormat, box: Box, ink: string, zoom: number, paper?: BoardPaper) {
  const layout = readRichCanvasTextLayout(object, text, format, box, ink, paper);
  if (!layout) return false;
  const sticky = object.type === 'sticky';
  if (!layout.lines.length) return true;
  const highlight = (area: Box, color: string) => {
    context.fillStyle = color;
    context.fillRect(area.x, area.y, Math.min(area.width, box.x + box.width - area.x), area.height);
  };
  if (!writesText(layout.size, zoom)) {
    visitHighlights(layout, box, highlight);
    for (const [index, line] of layout.lines.entries()) {
      const { left, top } = lineBox(layout, box, index);
      if (top < box.y - layout.leading / 2) continue; // Texte ouvert qui défile : ces lignes sont au-dessus de l’objet.
      for (const { x, width, style } of line.segments) {
        context.fillStyle = style.color;
        drawLineMark(context, left + x, top + layout.baseline, Math.min(width, box.x + box.width - left - x), layout.size);
      }
    }
    if (layout.overflows) fadeLongText(context, box, layout.lines.length, layout.leading, objectBodyFill(object));
    return true;
  }
  const fallback = sticky ? stickyTextFont : boardFont;
  context.save();
  context.beginPath();
  context.rect(box.x, box.y, box.width, box.height);
  context.clip();
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  visitRichCanvasText(layout, box, {
    highlight,
    text(value, x, baseline, style, rtl) {
      context.font = canvasFont(style, layout.size, fallback);
      context.fillStyle = style.color;
      if (rtl !== undefined) context.direction = rtl ? 'rtl' : 'ltr';
      context.fillText(value, x, baseline);
    },
    rule(x, y, width, height) {
      context.fillRect(x, y, width, height);
    },
  });
  context.restore();
  if (layout.overflows) fadeLongText(context, box, layout.lines.length, layout.leading, objectBodyFill(object));
  return true;
}

/** Au-delà de cette largeur, un nœud de carte mentale grandit en hauteur. */
const mindMapTextWidth = 320;
/** Largeur sous laquelle un nœud que l’on réduit ne descend pas, si son texte la remplit. */
const narrowestMindMapText = 120;

/** Taille qui montre tout le texte d’un nœud, jamais sous `least` : il s’élargit d’abord, puis passe à la ligne. */
export function fittedMindMapNode(object: BoardObject, format: BoardLabelTextFormat | null | undefined, least: Pick<BoardObject, 'w' | 'h'>,
  widest = Math.max(least.w, mindMapTextWidth)) {
  const source = normalizeBoardRichTextLines(object.text ?? '');
  const label = format?.label.basis === source ? format : plainLabelFormat(source);
  let { w, h } = least;
  if (!source.trim()) return { w, h };
  // La marge d’une forme dépend de sa taille : deux ou trois passages suffisent à la fixer.
  for (let pass = 0; pass < 4; pass++) {
    const measured = { ...object, id: `${object.id}:taille`, x: 0, y: 0, w, h };
    const area = shapeLabelArea(measured);
    const inset = shapeLabelInset(area, textStyle(measured).padding) * 2;
    const [across, down] = [area.box.w / w, area.box.h / h];
    const layout = (width: number) => richCanvasLayout(measured, source, label, { x: 0, y: 0, width: width * across - inset, height: Infinity }, '#000000');
    const longest = Math.max(...layout(widest).lines.map(line => line.width));
    const width = Math.min(widest, Math.max(w, Math.ceil((longest + inset) / across) + 1));
    const { lines, leading } = layout(width);
    const height = Math.max(h, Math.ceil((lines.length * leading + inset) / down));
    if (width === w && height === h) break;
    w = width;
    h = height;
  }
  return { w, h };
}
