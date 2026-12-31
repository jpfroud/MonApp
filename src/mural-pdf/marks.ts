/**
 * Lit la suite de gestes de dessin d’une page de PDF, telle que pdf.js la donne, et en tire des marques à leur place sur la page :
 * tracés, mots, images. Module pur : ni DOM, ni réseau, ni script du fichier. Ce que la page ne montre pas n’en sort jamais.
 */
export type Matrix = readonly [number, number, number, number, number, number];
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Segment = { curve: boolean; /** Un point, ou deux points de contrôle et l’arrivée. */ to: number[] };
export type Subpath = { x: number; y: number; segments: Segment[]; closed: boolean };
/** `op` : rang du geste, qui est aussi l’ordre des plans. `odd` : masque, motif ou fusion, que seule une image rend. */
type Common = { op: number; box: Box; alpha: number; odd: boolean; /** Coupé par le bord d’un cadre. */ cut: boolean };
export type PathMark = Common & { kind: 'path'; subpaths: Subpath[]; fill?: string; stroke?: string; lineWidth: number; dash: number[] };
export type TextMark = Common & { kind: 'text'; text: string; /** Début de la ligne d’écriture. */ x: number; y: number; angle: number; size: number; width: number;
  color: string; bold: boolean; italic: boolean };
export type ImageMark = Common & { kind: 'image'; /** Nom interne de l’image, pour lire ses points. */ image?: string };
export type OtherMark = Common & { kind: 'other' };
export type Mark = PathMark | TextMark | ImageMark | OtherMark;
export type PdfFont = { bold?: boolean; black?: boolean; italic?: boolean; vertical?: boolean; isType3Font?: boolean; fontMatrix?: readonly number[] | null; name?: string };
export type PageMarks = { width: number; height: number; marks: Mark[];
  /** Gestes de dessin que l’image d’un reste doit toujours rejouer : l’intérieur des masques. */ masks: ReadonlySet<number>;
  /** Mots présents dans le fichier que la page ne montre pas : comptés, jamais repris. */ unseen: number };
export type OperatorList = { fnArray: ArrayLike<number>; argsArray: ArrayLike<any> };

export const markLimits = Object.freeze({ operations: 3_000_000, marks: 200_000, segments: 2_000_000, glyphs: 3_000_000 });
export class TooComplexPage extends Error { override name = 'TooComplexPage'; }

/** Numéros de pdf.js 6.5, vérifiés par un essai : un changement de version qui les déplace se voit aussitôt. */
export const pdfOps = Object.freeze({ setLineWidth: 2, setDash: 6, setGState: 9, save: 10, restore: 11, transform: 12, stroke: 20, closeStroke: 21, fill: 22,
  eoFill: 23, fillStroke: 24, eoFillStroke: 25, closeFillStroke: 26, closeEOFillStroke: 27, endPath: 28, clip: 29, eoClip: 30, beginText: 31, setCharSpacing: 33,
  setWordSpacing: 34, setHScale: 35, setLeading: 36, setFont: 37, setTextRenderingMode: 38, setTextRise: 39, moveText: 40, setLeadingMoveText: 41, setTextMatrix: 42,
  nextLine: 43, showText: 44, setStrokeColorN: 53, setFillColorN: 55, setStrokeRGBColor: 58, setFillRGBColor: 59, shadingFill: 62, beginMarkedContent: 69,
  beginMarkedContentProps: 70, endMarkedContent: 71, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, beginGroup: 76, endGroup: 77, paintImageMaskXObject: 83,
  paintImageMaskXObjectGroup: 84, paintImageXObject: 85, paintInlineImageXObject: 86, paintInlineImageXObjectGroup: 87, paintImageXObjectRepeat: 88,
  paintImageMaskXObjectRepeat: 89, paintSolidColorImageMask: 90, constructPath: 91, setStrokeTransparent: 92, setFillTransparent: 93, rawFillPath: 94 });
const O = pdfOps;
const paintedImages = new Set<number>([O.paintImageMaskXObject, O.paintImageMaskXObjectGroup, O.paintImageXObject, O.paintInlineImageXObject,
  O.paintInlineImageXObjectGroup, O.paintImageXObjectRepeat, O.paintImageMaskXObjectRepeat, O.paintSolidColorImageMask]);
const filling = new Set<number>([O.fill, O.eoFill, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke]);
const stroking = new Set<number>([O.stroke, O.closeStroke, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke]);

/** Vrai si ce geste pose de l’encre : les autres préparent la suite et se rejouent toujours. */
export function paints(list: OperatorList, index: number) {
  const fn = list.fnArray[index];
  return fn === O.showText || fn === O.shadingFill || fn === O.rawFillPath || paintedImages.has(fn)
    || fn === O.constructPath && list.argsArray[index]?.[0] !== O.endPath;
}

const identity: Matrix = [1, 0, 0, 1, 0, 0];
const finite = (values: ArrayLike<number>) => Array.prototype.every.call(values, (value: unknown) => typeof value === 'number' && Number.isFinite(value));
/** `inner` d’abord, puis `outer`. */
export const multiply = (outer: Matrix, inner: Matrix): Matrix => [
  outer[0] * inner[0] + outer[2] * inner[1], outer[1] * inner[0] + outer[3] * inner[1],
  outer[0] * inner[2] + outer[2] * inner[3], outer[1] * inner[2] + outer[3] * inner[3],
  outer[0] * inner[4] + outer[2] * inner[5] + outer[4], outer[1] * inner[4] + outer[3] * inner[5] + outer[5]];
const at = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const matrix = (value: unknown): Matrix => {
  const list = value as ArrayLike<number> | null | undefined;
  return list && list.length === 6 && finite(list) ? [list[0], list[1], list[2], list[3], list[4], list[5]] : identity;
};
export const intersect = (a: Box, b: Box): Box => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
export const isEmpty = ({ x0, y0, x1, y1 }: Box) => !(x1 >= x0 && y1 >= y0);
export function boxOf(points: ArrayLike<number>): Box {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (let index = 0; index + 1 < points.length; index += 2) {
    box.x0 = Math.min(box.x0, points[index]); box.x1 = Math.max(box.x1, points[index]);
    box.y0 = Math.min(box.y0, points[index + 1]); box.y1 = Math.max(box.y1, points[index + 1]);
  }
  return box;
}
const rectangle = (m: Matrix, [x0, y0, x1, y1]: ArrayLike<number> & Iterable<number>) => boxOf([...at(m, x0, y0), ...at(m, x1, y0), ...at(m, x0, y1), ...at(m, x1, y1)]);

/** Place de chaque image qu’un seul geste pose. */
function copies(fn: number, args: ArrayLike<any>): Matrix[] {
  const along = (positions: ArrayLike<number> | undefined, a: number, b: number, c: number, d: number) =>
    Array.from({ length: Math.floor((positions?.length ?? 0) / 2) }, (_, index) => matrix([a, b, c, d, positions![2 * index], positions![2 * index + 1]]));
  if (fn === O.paintImageXObjectRepeat) return along(args[3], args[1], 0, 0, args[2]);
  if (fn === O.paintImageMaskXObjectRepeat) return along(args[5], args[1], args[2] ?? 0, args[3] ?? 0, args[4]);
  if (fn === O.paintImageMaskXObjectGroup) return Array.from(args[0] ?? [], (image: any) => matrix(image?.transform));
  if (fn === O.paintInlineImageXObjectGroup) return Array.from(args[1] ?? [], (image: any) => matrix(image?.transform));
  return [identity];
}

type State = { ctm: Matrix; clip: Box; fill: string; stroke: string; oddFill: boolean; oddStroke: boolean; fillAlpha: number; strokeAlpha: number; lineWidth: number; dash: number[];
  mask: boolean; groupMask: boolean; groupAlpha: number; font?: PdfFont; size: number; charSpacing: number; wordSpacing: number; scale: number; rise: number; leading: number; mode: number;
  text: Matrix; x: number; y: number; lineX: number; lineY: number };

const color = (value: unknown, fallback: string) => typeof value === 'string' && /^#[\da-f]{6}$/iu.test(value) ? value.toLowerCase() : fallback;
const boldName = /(?:^|[^a-z])(?:semi|demi|extra|ultra)?-?(?:bold|black|heavy)|(?:Semi|Demi|Extra|Ultra)?(?:Bold|Black|Heavy)/u;

function subpathsOf(data: ArrayLike<number>, m: Matrix, budget: { segments: number }) {
  const paths: Subpath[] = [];
  let current: Subpath | undefined, lastX = 0, lastY = 0;
  const open = () => {
    if (!current || current.closed) paths.push(current = { x: current?.x ?? lastX, y: current?.y ?? lastY, segments: [], closed: false });
    return current;
  };
  for (let index = 0; index < data.length;) {
    if (--budget.segments < 0) throw new TooComplexPage();
    const command = data[index++];
    if (command === 0) {
      [lastX, lastY] = at(m, data[index], data[index + 1]);
      paths.push(current = { x: lastX, y: lastY, segments: [], closed: false });
      index += 2;
    } else if (command === 1) {
      [lastX, lastY] = at(m, data[index], data[index + 1]);
      open().segments.push({ curve: false, to: [lastX, lastY] });
      index += 2;
    } else if (command === 2) {
      const to = [...at(m, data[index], data[index + 1]), ...at(m, data[index + 2], data[index + 3]), ...at(m, data[index + 4], data[index + 5])];
      [lastX, lastY] = [to[4], to[5]];
      open().segments.push({ curve: true, to });
      index += 6;
    } else if (command === 3) {
      const [cx, cy] = at(m, data[index], data[index + 1]), [x, y] = at(m, data[index + 2], data[index + 3]);
      open().segments.push({ curve: true, to: [lastX + (cx - lastX) * 2 / 3, lastY + (cy - lastY) * 2 / 3, x + (cx - x) * 2 / 3, y + (cy - y) * 2 / 3, x, y] });
      [lastX, lastY] = [x, y];
      index += 4;
    } else if (command === 4) {
      if (current) { current.closed = true; [lastX, lastY] = [current.x, current.y]; }
    } else break;
  }
  return paths.filter(({ segments }) => segments.length);
}

/** Écriture de droite à gauche : le PDF range les lettres comme on les voit, le tableau comme on les tape. */
const rightToLeft = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u;
export function readingOrder(seen: string) {
  if (!rightToLeft.test(seen)) return seen;
  return [...seen].reverse().join('').replace(/[^\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\s]+(?:\s+[^\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\s]+)*/gu, part => [...part].reverse().join(''));
}

export function readMarks(list: OperatorList, { width, height, transform, font, visible = () => true, limits = markLimits }: {
  width: number; height: number; /** Du PDF vers la page, l’ordonnée vers le bas. */ transform: readonly number[];
  font: (name: string) => PdfFont | undefined; /** Calques que le PDF montre. */ visible?: (layer: unknown) => boolean; limits?: Record<keyof typeof markLimits, number>;
}): PageMarks {
  const { fnArray, argsArray } = list;
  if (fnArray.length > limits.operations) throw new TooComplexPage();
  const page: Box = { x0: 0, y0: 0, x1: width, y1: height };
  const marks: Mark[] = [], masks = new Set<number>(), stack: State[] = [], layers: boolean[] = [], groups: { mask: boolean; depth: number }[] = [];
  const budget = { segments: limits.segments, glyphs: limits.glyphs };
  let state: State = { ctm: matrix(transform), clip: page, fill: '#000000', stroke: '#000000', oddFill: false, oddStroke: false, fillAlpha: 1, strokeAlpha: 1, lineWidth: 1,
    dash: [], mask: false, groupMask: false, groupAlpha: 1, size: 0, charSpacing: 0, wordSpacing: 0, scale: 1, rise: 0, leading: 0, mode: 0, text: identity, x: 0, y: 0, lineX: 0, lineY: 0 };
  let pendingClip = false, hiddenLayers = 0, maskDepth = 0, unseen = 0;

  const masked = () => state.mask || state.groupMask;
  const save = () => { stack.push({ ...state }); };
  const restore = () => { state = stack.pop() ?? state; };
  const add = (mark: Mark) => {
    if (marks.length >= limits.marks) throw new TooComplexPage();
    marks.push(mark);
  };
  /** Ce qui se voit d’un cadre ; rien s’il est hors de la page ou de sa découpe. */
  const shown = (box: Box) => {
    if (!finite([box.x0, box.y0, box.x1, box.y1])) return;
    const seen = intersect(box, intersect(state.clip, page));
    if (isEmpty(seen)) return;
    const slack = 0.01 * Math.max(box.x1 - box.x0, box.y1 - box.y0) + 0.5;
    return { box: seen, cut: seen.x0 - box.x0 > slack || seen.y0 - box.y0 > slack || box.x1 - seen.x1 > slack || box.y1 - seen.y1 > slack };
  };
  const moveText = (x: number, y: number) => { state.x = state.lineX += x; state.y = state.lineY += y; };

  function showText(op: number, glyphs: unknown) {
    const { font: face, size, text, ctm, mode, scale } = state;
    if (!Array.isArray(glyphs) || !face || !size) return;
    const direction = size < 0 ? -1 : 1, em = Math.abs(size), unit = em * (face.fontMatrix?.[0] || 0.001);
    const whole = multiply(ctm, text), across = Math.hypot(whole[0], whole[1]), down = Math.hypot(whole[2], whole[3]);
    const clip = intersect(state.clip, page);
    const painted = (mode & 3) === 3 ? 0 : ((mode & 3) === 1 ? state.strokeAlpha : state.fillAlpha) * state.groupAlpha;
    let advance = 0, seen = '', start = 0, end = 0, letters = 0, unknown = 0, dropped = false;
    for (const glyph of glyphs) {
      if (--budget.glyphs < 0) throw new TooComplexPage();
      if (typeof glyph === 'number') {
        // Un écart de plus d’un cinquième de cadratin sépare deux mots, même sans espace écrite.
        const gap = -glyph / 1000;
        if (gap > 0.2 && seen && !/\s$/u.test(seen)) seen += ' ';
        advance += gap * em;
        continue;
      }
      const vertical = face.vertical ? -(glyph?.vmetric?.[0] ?? -1000) : Number(glyph?.width) || 0;
      const step = vertical * unit * (face.vertical ? 1 : direction) + ((glyph?.isSpace ? state.wordSpacing : 0) + state.charSpacing) * direction;
      const middle = (advance + step / 2) * scale * direction;
      const [mx, my] = face.vertical ? at(whole, state.x, state.y - advance - step / 2) : at(whole, state.x + middle, state.y + state.rise + em * 0.3);
      const unicode = typeof glyph?.unicode === 'string' ? glyph.unicode : '';
      if (mx >= clip.x0 && mx <= clip.x1 && my >= clip.y0 && my <= clip.y1) {
        if (!letters++) start = advance;
        end = advance + step;
        const readable = unicode.replace(/[\p{Cc}\p{Co}\p{Cs}\ufffd]/gu, '').replace(/\u02bc/gu, '’');
        if (!readable && !glyph?.isSpace) unknown += 1;
        seen += glyph?.isSpace && !readable ? ' ' : readable;
      } else if (unicode.trim()) dropped = true;
      advance += step;
    }
    const from = start * scale * direction, to = end * scale * direction;
    const [x, y] = face.vertical ? at(whole, state.x, state.y - start) : at(whole, state.x + from, state.y + state.rise);
    const reach = em * (face.vertical ? 0.5 : 1);
    const corners = face.vertical ? [state.x - reach, state.y - end, state.x + reach, state.y - start]
      : [state.x + from, state.y + state.rise - reach * 0.25, state.x + to, state.y + state.rise + reach * 0.85];
    if (face.vertical) state.y -= advance;
    else state.x += advance * scale * direction;
    if (dropped) unseen += 1;
    if (!letters) return;
    if (!seen.trim() && !unknown) return;
    if (painted < 0.05) { unseen += 1; return; }
    const place = shown(rectangle(whole, corners));
    if (!place) { unseen += 1; return; }
    const common = { op, ...place, alpha: painted, odd: masked() || state.oddFill };
    const height = em * down, ratio = face.fontMatrix?.[0] ? face.fontMatrix[0] * 1000 : 1;
    // Des lettres sans correspondance, un texte vertical ou en miroir : seule une image les rend bien.
    const mirrored = whole[0] * whole[3] - whole[1] * whole[2] > 0;
    if (unknown > letters / 4 || face.vertical || mirrored || common.odd || !(across > 0) || !(height > 0.1)) { add({ ...common, kind: 'other' }); return; }
    const backwards = direction * scale < 0;
    add({ ...common, kind: 'text', text: readingOrder(seen), x, y, angle: Math.atan2(whole[1], whole[0]) * 180 / Math.PI + (backwards ? 180 : 0),
      size: face.isType3Font && ratio > 5 ? height * ratio : height, width: Math.abs(to - from) * across,
      color: (mode & 3) === 1 ? state.stroke : state.fill, bold: Boolean(face.bold || face.black || boldName.test(face.name ?? '')),
      italic: Boolean(face.italic || /italic|oblique/iu.test(face.name ?? '')) });
  }

  for (let op = 0; op < fnArray.length; op += 1) {
    const fn = fnArray[op], args = argsArray[op] ?? [];
    if (maskDepth && paints(list, op)) masks.add(op);
    if (fn === O.beginMarkedContent || fn === O.beginMarkedContentProps) {
      const shownLayer = !(fn === O.beginMarkedContentProps && args[0] === 'OC') || visible(args[1]);
      layers.push(shownLayer);
      if (!shownLayer) hiddenLayers += 1;
      continue;
    }
    if (fn === O.endMarkedContent) { if (layers.pop() === false) hiddenLayers -= 1; continue; }
    // pdf.js n’ouvre ni ne ferme un groupe dans un calque masqué : son état ne change pas non plus ici.
    const ink = !hiddenLayers && !maskDepth;
    switch (fn) {
      case O.save: save(); break;
      case O.restore: restore(); break;
      case O.transform: state.ctm = multiply(state.ctm, matrix(args)); break;
      case O.setLineWidth: state.lineWidth = Math.abs(Number(args[0])) || 0; break;
      case O.setDash: state.dash = Array.from(args[0] ?? [], Number).slice(0, 8); break;
      case O.setFillRGBColor: state.fill = color(args[0], state.fill); state.oddFill = false; break;
      case O.setStrokeRGBColor: state.stroke = color(args[0], state.stroke); state.oddStroke = false; break;
      case O.setFillColorN: state.oddFill = true; break;
      case O.setStrokeColorN: state.oddStroke = true; break;
      case O.setFillTransparent: state.oddFill = true; break;
      case O.setStrokeTransparent: state.oddStroke = true; break;
      case O.setGState:
        for (const [key, value] of Array.isArray(args[0]) ? args[0] : []) {
          if (key === 'LW') state.lineWidth = Math.abs(Number(value)) || 0;
          else if (key === 'D') state.dash = Array.from(value?.[0] ?? [], Number).slice(0, 8);
          else if (key === 'CA') state.strokeAlpha = Number(value);
          else if (key === 'ca') state.fillAlpha = Number(value);
          else if (key === 'SMask') state.mask = Boolean(value);
          else if (key === 'Font') { state.font = font(String(value?.[0])); state.size = Number(value?.[1]) || 0; }
        }
        break;
      case O.beginText: state.text = identity; state.x = state.y = state.lineX = state.lineY = 0; break;
      case O.setCharSpacing: state.charSpacing = Number(args[0]) || 0; break;
      case O.setWordSpacing: state.wordSpacing = Number(args[0]) || 0; break;
      case O.setHScale: state.scale = (Number(args[0]) || 100) / 100; break;
      case O.setLeading: state.leading = -(Number(args[0]) || 0); break;
      case O.setFont: state.font = font(String(args[0])); state.size = Number(args[1]) || 0; break;
      case O.setTextRenderingMode: state.mode = Number(args[0]) || 0; break;
      case O.setTextRise: state.rise = Number(args[0]) || 0; break;
      case O.moveText: moveText(Number(args[0]) || 0, Number(args[1]) || 0); break;
      case O.setLeadingMoveText: state.leading = Number(args[1]) || 0; moveText(Number(args[0]) || 0, Number(args[1]) || 0); break;
      case O.setTextMatrix: state.text = matrix(args.length === 6 ? args : args[0]); state.x = state.y = state.lineX = state.lineY = 0; break;
      case O.nextLine: moveText(0, state.leading); break;
      case O.showText: if (ink) showText(op, args[0]); break;
      case O.clip: case O.eoClip: pendingClip = true; break;
      case O.paintFormXObjectBegin:
        if (hiddenLayers) break;
        save();
        state.ctm = multiply(state.ctm, matrix(args[0]));
        if (args[1]?.length === 4 && finite(args[1])) state.clip = intersect(state.clip, rectangle(state.ctm, args[1]));
        break;
      case O.paintFormXObjectEnd: if (!hiddenLayers) restore(); break;
      case O.beginGroup: {
        if (hiddenLayers) break;
        save();
        const { bbox, matrix: inner, smask } = args[0] ?? {};
        if (bbox?.length === 4 && finite(bbox)) state.clip = smask ? state.clip : intersect(state.clip, rectangle(multiply(state.ctm, matrix(inner)), bbox));
        groups.push({ mask: Boolean(smask), depth: stack.length });
        if (smask) maskDepth += 1;
        // Un groupe se peint d’abord seul, puis d’un bloc avec l’opacité et le masque du moment.
        state.groupAlpha *= state.fillAlpha;
        state.fillAlpha = state.strokeAlpha = 1;
        state.groupMask ||= state.mask;
        state.mask = false;
        break;
      }
      case O.endGroup: {
        if (hiddenLayers) break;
        if (groups.pop()?.mask) maskDepth -= 1;
        restore();
        break;
      }
      case O.constructPath: {
        const [paint, data] = args, filled = filling.has(paint), stroked = stroking.has(paint);
        const clipping = pendingClip;
        pendingClip = false;
        const points = data?.[0];
        if (!points?.length || !finite(points)) { if (clipping) state.clip = { x0: 0, y0: 0, x1: -1, y1: -1 }; break; }
        const subpaths = subpathsOf(points, state.ctm, budget);
        const outline = boxOf(subpaths.flatMap(({ x, y, segments }) => [x, y, ...segments.flatMap(({ to }) => to)]));
        if (ink && (filled || stroked) && subpaths.length) {
          const width = state.lineWidth * Math.sqrt(Math.abs(state.ctm[0] * state.ctm[3] - state.ctm[1] * state.ctm[2]));
          const visibleFill = filled && state.fillAlpha * state.groupAlpha >= 0.01, visibleStroke = stroked && state.strokeAlpha * state.groupAlpha >= 0.01;
          const reach = visibleStroke ? width / 2 : 0;
          const place = shown({ x0: outline.x0 - reach, y0: outline.y0 - reach, x1: outline.x1 + reach, y1: outline.y1 + reach });
          if (place && (visibleFill || visibleStroke)) {
            if (paint === O.closeStroke || paint === O.closeFillStroke || paint === O.closeEOFillStroke) subpaths.at(-1)!.closed = true;
            const zoom = Math.hypot(state.ctm[0], state.ctm[1]);
            add({ kind: 'path', op, ...place, subpaths, ...(visibleFill && { fill: state.fill }), ...(visibleStroke && { stroke: state.stroke }), lineWidth: width,
              dash: state.dash.some(length => length > 0) ? state.dash.map(length => length * zoom) : [], alpha: (visibleFill ? state.fillAlpha : state.strokeAlpha) * state.groupAlpha,
              odd: masked() || visibleFill && state.oddFill || visibleStroke && state.oddStroke });
          }
        }
        if (clipping) state.clip = intersect(state.clip, outline);
        break;
      }
      case O.shadingFill: case O.rawFillPath: {
        const place = ink && shown(state.clip);
        if (place) add({ kind: 'other', op, ...place, alpha: state.fillAlpha * state.groupAlpha, odd: true });
        break;
      }
      default:
        if (ink && paintedImages.has(fn)) {
          // Une image occupe le carré unité. pdf.js réunit plusieurs copies en un geste : chacune garde sa place.
          const alpha = state.fillAlpha * state.groupAlpha;
          if (alpha >= 0.01) for (const place of copies(fn, args)) {
            const seen = shown(rectangle(multiply(state.ctm, place), [0, 0, 1, 1]));
            if (seen) add({ kind: 'image', op, ...seen, alpha, odd: masked(), ...(typeof args[0] === 'string' && { image: args[0] }) });
          }
        }
    }
  }
  return { width, height, marks, masks, unseen };
}
