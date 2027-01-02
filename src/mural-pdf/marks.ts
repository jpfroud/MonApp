/**
 * Lit la suite de gestes de dessin d’une page de PDF, telle que pdf.js la donne, et en tire des marques à leur place sur la page :
 * tracés, mots, images. Module pur : ni DOM, ni réseau, ni script du fichier. Ce que la page ne montre pas n’en sort jamais.
 */
export type Matrix = readonly [number, number, number, number, number, number];
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Segment = { curve: boolean; /** Un point, ou deux points de contrôle et l’arrivée. */ to: number[] };
export type Subpath = { x: number; y: number; segments: Segment[]; closed: boolean };
/** `op` : rang du geste, qui est aussi l’ordre des plans. `odd` : masque, motif ou fusion, que seule une image rend. */
type Common = { op: number; box: Box; alpha: number; odd: boolean; hollow?: boolean; /** Fusion avec ce qui est dessous, comme un surligneur. */ blend: boolean; /** Coupé par le bord d’un cadre. */ cut: boolean;
  /** Dernière forme peinte dans un bloc qui contient celui-ci : certains PDF gardent ainsi l’arbre des objets. */ within?: number;
  /** Rang du « q » qui ouvre son bloc. */ block?: number; /** Rang de la découpe où il est peint. */ window?: number };
export type PathMark = Common & { kind: 'path'; subpaths: Subpath[]; fill?: string; stroke?: string; lineWidth: number; dash: number[]; /** Opacité du trait ; `alpha` est celle du fond. */ strokeAlpha: number };
export type TextMark = Common & { kind: 'text'; text: string; /** Début de la ligne d’écriture. */ x: number; y: number; angle: number; size: number; width: number;
  color: string; bold: boolean; italic: boolean; /** Du début au premier espace. */ word: number; /** Aucun espace : le mot continue peut-être. */ open: boolean;
  /** Début de chaque caractère le long de la ligne ; absent si l’ordre des lettres a changé. */ stops?: number[];
  /** Boîte où ce texte est écrit, si le PDF en donne une. */ frame?: Box; /** Repère où il est écrit : deux textes voisins ont chacun le leur. */ home?: string };
export type ImageMark = Common & { kind: 'image'; /** Nom interne de l’image, pour lire ses points. */ image?: string };
/** `hollow` : sous une découpe que rien ici ne sait rejouer ; son image montrerait ce que la page cache. */
export type OtherMark = Common & { kind: 'other' };
export type Mark = PathMark | TextMark | ImageMark | OtherMark;
export type PdfFont = { bold?: boolean; black?: boolean; italic?: boolean; vertical?: boolean; missingFile?: boolean; isInvalidPDFjsFont?: boolean; isType3Font?: boolean; fontMatrix?: readonly number[] | null; name?: string };
export type PageMarks = { width: number; height: number; marks: Mark[];
  /** Gestes que l’image d’un reste doit toujours rejouer : l’intérieur des masques, et les lettres qui ne font que découper. */ masks: ReadonlySet<number>;
  /** Tracés à la fois peints et découpants : sans leur encre, leur découpe compte encore. */ clippers: ReadonlySet<number>;
  /** Déplacement que chaque texte laisse derrière lui, en millièmes de cadratin : le suivant part de là. */ advances: ReadonlyMap<number, number>;
  /** Mots présents dans le fichier que la page ne montre pas : comptés, jamais repris. */ unseen: number; /** Textes où une lettre n’a pas de sens connu : elle manque. */ illegible: number };
export type OperatorList = { fnArray: ArrayLike<number>; argsArray: ArrayLike<any> };

export const markLimits = Object.freeze({ operations: 3_000_000, marks: 200_000, segments: 2_000_000, glyphs: 3_000_000, depth: 5_000 });
export class TooComplexPage extends Error { override name = 'TooComplexPage'; }

/** Numéros de pdf.js 6.5, vérifiés par un essai : un changement de version qui les déplace se voit aussitôt. */
export const pdfOps = Object.freeze({ setLineWidth: 2, setLineCap: 3, setDash: 6, setGState: 9, save: 10, restore: 11, transform: 12, stroke: 20, closeStroke: 21, fill: 22,
  eoFill: 23, fillStroke: 24, eoFillStroke: 25, closeFillStroke: 26, closeEOFillStroke: 27, endPath: 28, clip: 29, eoClip: 30, beginText: 31, endText: 32, setCharSpacing: 33,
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

// Un calque masqué est un contenu marqué : sauter son début sans sa fin, ou l’inverse, cacherait ce qui suit.
const closers = new Map<number, readonly number[]>([[O.restore, [O.save]], [O.paintFormXObjectEnd, [O.paintFormXObjectBegin]], [O.endGroup, [O.beginGroup]],
  [O.endMarkedContent, [O.beginMarkedContent, O.beginMarkedContentProps]]]);
const openers = new Set<number>([...closers.values()].flat());
/** Fin de chaque bloc « q … Q », par le rang de son début. Un bloc entier rend l’état qu’il a trouvé : sans rien à y dessiner, il se saute. */
export function wholeBlocks(list: OperatorList): ReadonlyMap<number, number> {
  const ends = new Map<number, number>(), open: number[] = [];
  for (let index = 0; index < list.fnArray.length; index += 1) {
    const fn = list.fnArray[index], opening = closers.get(fn);
    if (openers.has(fn)) { open.push(index); continue; }
    if (!opening) continue;
    const start = open.pop();
    // Des blocs mal emboîtés : tout se rejoue, comme avant.
    if (start === undefined || !opening.includes(list.fnArray[start])) return new Map();
    if (fn === O.restore) ends.set(start, index);
  }
  return ends;
}
/** Gestes à rejouer pour ne peindre que `needed` : les blocs qui n’en contiennent aucun sont sautés d’un coup. À appeler dans l’ordre. */
export function onlyBlocksWith(ends: ReadonlyMap<number, number>, needed: Iterable<number>) {
  const wanted = Float64Array.from(new Set(needed)).sort();
  let until = -1, next = 0;
  return (index: number) => {
    if (index <= until) return false;
    while (next < wanted.length && wanted[next] < index) next += 1;
    const end = ends.get(index);
    if (end === undefined || next < wanted.length && wanted[next] <= end) return true;
    until = end;
    return false;
  };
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

type Pt = readonly [number, number];
/** Découpe qui n’est pas un rectangle droit : ses contours, et la règle qui dit ce qu’ils gardent. */
type Cut = { contours: Pt[][]; evenOdd: boolean; size: number };
function holds({ contours, evenOdd }: Cut, x: number, y: number) {
  let winding = 0, crossed = 0;
  for (const contour of contours) for (let index = 0, before = contour.length - 1; index < contour.length; before = index, index += 1) {
    const [ax, ay] = contour[index], [bx, by] = contour[before];
    if (ay > y === by > y || x >= (bx - ax) * (y - ay) / (by - ay) + ax) continue;
    crossed += 1;
    winding += ay > by ? 1 : -1;
  }
  return evenOdd ? crossed % 2 === 1 : winding !== 0;
}
/** Contours d’une découpe, courbes suivies de près ; rien pour un rectangle droit, que son cadre décrit déjà ; `null` si elle est trop compliquée. */
function cutOf(paths: readonly Subpath[], evenOdd: boolean): Cut | null | undefined {
  if (paths.reduce((sum, { segments }) => sum + segments.length, 0) > 256) return null;
  const contours = paths.map(path => {
    const points: Pt[] = [[path.x, path.y]];
    let [x, y] = points[0];
    for (const { curve, to } of path.segments) {
      if (curve) for (const t of [0.25, 0.5, 0.75]) { const u = 1 - t; points.push([u ** 3 * x + 3 * u * u * t * to[0] + 3 * u * t * t * to[2] + t ** 3 * to[4], u ** 3 * y + 3 * u * u * t * to[1] + 3 * u * t * t * to[3] + t ** 3 * to[5]]); }
      [x, y] = to.slice(-2);
      points.push([x, y]);
    }
    return points;
  });
  const [points] = contours, box = boxOf(points.flat()), slack = 0.01 + 0.001 * Math.max(box.x1 - box.x0, box.y1 - box.y0);
  // Sans points confondus ni retour au départ : un rectangle droit n’a plus que ses quatre coins, chacun une fois.
  const near = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) <= slack && Math.abs(a[1] - b[1]) <= slack, corners = points.filter((point, index) => !index || !near(point, points[index - 1]));
  if (corners.length > 1 && near(corners[0], corners.at(-1)!)) corners.pop();
  const straight = contours.length === 1 && corners.length === 4 && corners.every((corner, index) => corners.findIndex(other => near(corner, other)) === index) && points.every(([px, py]) => Math.min(px - box.x0, box.x1 - px) <= slack && Math.min(py - box.y0, box.y1 - py) <= slack)
    // Un triangle ou un nœud papillon a aussi ses points sur les coins : seule l’aire dit que le cadre est plein.
    && Math.abs(points.reduce((sum, [px, py], index) => { const [nx, ny] = points[(index + 1) % points.length]; return sum + px * ny - nx * py; }, 0)) / 2 > 0.99 * (box.x1 - box.x0) * (box.y1 - box.y0);
  return straight ? undefined : { contours, evenOdd, size: contours.reduce((sum, { length }) => sum + length, 0) };
}

type State = { /** Rang de la dernière découpe. */ window?: number; ctm: Matrix; clip: Box; fill: string; stroke: string; oddFill: boolean; oddStroke: boolean; fillAlpha: number; strokeAlpha: number; lineWidth: number; cap: number; dash: number[];
  mask: boolean; groupMask: boolean; blend: boolean; /** Découpes qui ne sont pas un rectangle droit ; `null` : découpe par des lettres, impossible à suivre. */ cuts: readonly (Cut | null)[]; groupAlpha: number; hollow: boolean; font?: PdfFont; size: number; charSpacing: number; wordSpacing: number; scale: number; rise: number; leading: number; mode: number;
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
      const from: [number, number] = [lastX, lastY];
      const to = [...at(m, data[index], data[index + 1]), ...at(m, data[index + 2], data[index + 3]), ...at(m, data[index + 4], data[index + 5])];
      [lastX, lastY] = [to[4], to[5]];
      // Un coin droit s’écrit parfois comme une courbe dont tous les points se confondent.
      if ([0, 2, 4].some(at => Math.abs(to[at] - from[0]) > 1e-3 || Math.abs(to[at + 1] - from[1]) > 1e-3)) open().segments.push({ curve: true, to });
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
  const marks: Mark[] = [], masks = new Set<number>(), clippers = new Set<number>(), advances = new Map<number, number>(), stack: State[] = [], scopes: (number | undefined)[] = [undefined], layers: boolean[] = [], groups: { mask: boolean; depth: number }[] = [];
  const budget = { segments: limits.segments, glyphs: limits.glyphs };
  const blocks: number[] = [], hidden: { text: string; x: number; y: number }[] = [];
  let current = 0;
  let state: State = { ctm: matrix(transform), clip: page, fill: '#000000', stroke: '#000000', oddFill: false, oddStroke: false, fillAlpha: 1, strokeAlpha: 1, lineWidth: 1, cap: 0,
    dash: [], mask: false, groupMask: false, blend: false, cuts: [], groupAlpha: 1, hollow: false, size: 0, charSpacing: 0, wordSpacing: 0, scale: 1, rise: 0, leading: 0, mode: 0, text: identity, x: 0, y: 0, lineX: 0, lineY: 0 };
  let pendingClip = false, evenOdd = false, hiddenLayers = 0, maskDepth = 0, unseen = 0, illegible = 0, lettersCut = false, inkedCut = false;

  const masked = () => state.mask || state.groupMask;
  /** Vrai si une découpe irrégulière touche ces points : seule une image, découpée pour de vrai, rend alors ce qui se voit. */
  const nibbled = (points: readonly Pt[], known = false) => state.cuts.some(cut => {
    if (!cut) return !known;
    budget.segments -= cut.size * points.length;
    if (budget.segments < 0) throw new TooComplexPage();
    return points.some(([x, y]) => !holds(cut, x, y));
  });
  /** Points d’un tracé, tirés d’un cheveu vers son milieu : une forme découpée par son propre contour reste entière. */
  const inset = (paths: readonly Subpath[], box: Box) => {
    const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2, near = (x: number, y: number): Pt => [cx + (x - cx) * 0.98, cy + (y - cy) * 0.98];
    return paths.flatMap(({ x, y, segments }) => [near(x, y), ...segments.map(({ to }) => near(to.at(-2)!, to.at(-1)!))]);
  };
  const save = () => {
    if (stack.length >= limits.depth) throw new TooComplexPage();
    stack.push({ ...state });
    scopes.push(undefined);
    blocks.push(current);
  };
  const restore = () => { blocks.pop(); state = stack.pop() ?? state; if (scopes.length > 1) scopes.pop(); };
  /** Forme du bloc parent le plus proche ; `own` : celle de ce bloc compte aussi. */
  const within = (own: boolean) => {
    // Des blocs emboîtés par milliers ne se remontent pas un à un.
    for (let at = scopes.length - (own ? 1 : 2), seen = 0; at >= 0 && seen < 64; at -= 1, seen += 1) if (scopes[at] !== undefined) return { within: scopes[at] };
    return {};
  };
  const add = (mark: Mark) => {
    if (marks.length >= limits.marks) throw new TooComplexPage();
    marks.push({ ...mark, ...(blocks.length && { block: blocks.at(-1) }), ...(state.window !== undefined && { window: state.window }), ...(state.hollow && { hollow: true }) });
  };
  /** Ce qui se voit d’un cadre ; rien s’il est hors de la page ou de sa découpe. */
  const shown = (box: Box) => {
    if (!finite([box.x0, box.y0, box.x1, box.y1])) return;
    const seen = intersect(box, intersect(state.clip, page));
    if (isEmpty(seen)) return;
    const slack = 0.01 * Math.max(box.x1 - box.x0, box.y1 - box.y0) + 0.5;
    return { box: seen, cut: seen.x0 - box.x0 > slack || seen.y0 - box.y0 > slack || box.x1 - seen.x1 > slack || box.y1 - seen.y1 > slack };
  };
  /** Découpe par le cadre d’un bloc ; tourné, il est suivi par ses quatre coins. */
  const boxed = (m: Matrix, [x0, y0, x1, y1]: ArrayLike<number> & Iterable<number>) => {
    state.clip = intersect(state.clip, rectangle(m, [x0, y0, x1, y1]));
    if (Math.abs(m[0] * m[1]) + Math.abs(m[2] * m[3]) > 1e-6) state.cuts = [...state.cuts, { contours: [[at(m, x0, y0), at(m, x1, y0), at(m, x1, y1), at(m, x0, y1)]], evenOdd: false, size: 4 }];
  };
  const moveText = (x: number, y: number) => { state.x = state.lineX += x; state.y = state.lineY += y; };

  /** `silent` : dans un calque masqué ou un masque, le texte avance sans rien montrer. */
  function showText(op: number, glyphs: unknown, silent: boolean) {
    const { font: face, size, text, ctm, mode, scale } = state;
    if (!Array.isArray(glyphs) || !size) return;
    if (!face) { if (glyphs.length) unseen += 1; return; }
    // Les mêmes formules que pdf.js : une taille négative écrit vers la gauche, tête en bas ; en vertical, écarts et espacement changent de sens.
    const direction = size < 0 ? -1 : 1, along = scale * direction, em = Math.abs(size), unit = em * (face.fontMatrix?.[0] || 0.001);
    const whole = multiply(ctm, text), across = Math.hypot(whole[0], whole[1]), down = Math.hypot(whole[2], whole[3]);
    const clip = intersect(state.clip, page);
    const painted = (mode & 3) === 3 ? 0 : ((mode & 3) === 1 ? state.strokeAlpha : state.fillAlpha) * state.groupAlpha;
    let word: number | undefined, advance = 0, seen = '', start = 0, end = 0, letters = 0, unknown = 0, dropped = false, spaced = true;
    const stops: number[] = [];
    for (const glyph of glyphs) {
      if (--budget.glyphs < 0) throw new TooComplexPage();
      if (typeof glyph === 'number') {
        // pdf.js écrit d’un trait, sans écarts ni espacement, un texte dont la police est illisible.
        if (face.isInvalidPDFjsFont) continue;
        // Un écart de plus d’un cinquième de cadratin sépare deux mots, même sans espace écrite.
        const gap = (face.vertical ? glyph : -glyph) / 1000;
        if (gap > 0.2 && !spaced) { seen += ' '; stops.push(advance); spaced = true; }
        advance += gap * em;
        continue;
      }
      const size = face.vertical ? -(glyph?.vmetric?.[0] ?? -1000) : Number(glyph?.width) || 0;
      const spacing = face.isInvalidPDFjsFont ? 0 : ((glyph?.isSpace ? state.wordSpacing : 0) + state.charSpacing) * direction, step = size * unit + (face.vertical ? -spacing : spacing);
      const [mx, my] = face.vertical ? at(whole, state.x, state.y + state.rise - (advance + step / 2) * direction) : at(whole, state.x + (advance + step / 2) * along, state.y + state.rise + em * 0.3 * direction);
      const unicode = typeof glyph?.unicode === 'string' ? glyph.unicode : '';
      // Une lettre absente de la police ne se dessine pas ; une espace n’a jamais de dessin.
      const inked = glyph?.isInFont !== false || !unicode.trim() || Boolean(face.missingFile) || Boolean(face.isType3Font);
      if (inked && mx >= clip.x0 && mx <= clip.x1 && my >= clip.y0 && my <= clip.y1 && !nibbled([[mx, my]], true)) {
        if (!letters++) start = advance;
        if (word === undefined && (glyph?.isSpace || /^\s/u.test(unicode)) && seen.trim()) word = advance - start;
        end = advance + step;
        const readable = unicode.replace(/[\p{Cc}\p{Co}\p{Cs}\ufffd]/gu, '').replace(/\u02bc/gu, '’');
        if (!readable && !glyph?.isSpace) unknown += 1;
        const written = glyph?.isSpace && !readable ? ' ' : readable;
        for (let index = 0; index < written.length; index += 1) stops.push(advance);
        seen += written;
        if (written) spaced = /\s$/u.test(written);
      } else if (unicode.trim()) dropped = true;
      advance += step;
    }
    const from = start * along, to = end * along;
    const [x, y] = face.vertical ? at(whole, state.x, state.y + state.rise - start * direction) : at(whole, state.x + from, state.y + state.rise);
    const reach = em * (face.vertical ? 0.5 : 1);
    const corners = face.vertical ? [state.x - reach, state.y + state.rise - end * direction, state.x + reach, state.y + state.rise - start * direction]
      : [state.x + from, state.y + state.rise - reach * 0.25 * direction, state.x + to, state.y + state.rise + reach * 0.85 * direction];
    if (face.vertical) state.y -= advance;
    else state.x += advance * along;
    advances.set(op, (face.vertical ? 1 : -1) * advance * 1000 / em);
    if (mode & 4) {
      lettersCut = true;
      if ((mode & 3) === 3) masks.add(op); else inkedCut = true;
    }
    // Une largeur nulle ne dessine rien.
    const hide = () => { unseen += 1; if (hidden.length < 2000) hidden.push({ text: readingOrder(seen), x, y }); };
    if (silent || !scale) { if (!maskDepth && seen.trim()) hide(); return; }
    if (dropped) unseen += 1;
    if (!letters) return;
    if (!seen.trim() && !unknown) return;
    if (painted < 0.05) { hide(); return; }
    const place = shown(rectangle(whole, corners));
    if (!place) { hide(); return; }
    const common = { op, ...place, alpha: painted, blend: state.blend, odd: masked() || state.oddFill || state.cuts.includes(null) };
    const tall = em * down, ratio = face.fontMatrix?.[0] ? face.fontMatrix[0] * 1000 : 1;
    // Des lettres sans correspondance, un texte vertical ou en miroir : seule une image les rend bien.
    const mirrored = (whole[0] * whole[3] - whole[1] * whole[2]) * scale > 0;
    if (unknown > letters / 4 || face.vertical || mirrored || common.odd || !(across > 0) || !(tall > 0.1)
      // Une lettre démesurée n’est plus un texte.
      || Math.abs(to - from) * across > 2 * (width + height) || tall > 2 * (width + height)) { add({ ...common, kind: 'other' }); return; }
    if (unknown) illegible += 1;
    const ordered = readingOrder(seen);
    add({ ...common, kind: 'text', text: ordered, ...(ordered === seen && { stops: stops.map(stop => (stop - start) * Math.abs(scale) * across) }), x, y, angle: Math.atan2(whole[1], whole[0]) * 180 / Math.PI + (along < 0 ? 180 : 0),
      size: face.isType3Font && ratio > 5 ? tall * ratio : tall, width: Math.abs(to - from) * across,
      color: (mode & 3) === 1 ? state.stroke : state.fill, word: (word ?? Math.abs(end - start)) * Math.abs(scale) * across, open: word === undefined,
      ...(state.clip.x1 - state.clip.x0 < width - 1 || state.clip.y1 - state.clip.y0 < height - 1 ? { frame: state.clip } : {}), ...within(true), home: ctm.map(value => value.toFixed(1)).join(), bold: Boolean(face.bold || face.black || boldName.test(face.name ?? '')),
      italic: Boolean(face.italic || /italic|oblique/iu.test(face.name ?? '')) });
  }

  for (let op = 0; op < fnArray.length; op += 1) {
    const fn = fnArray[op], args = argsArray[op] ?? [];
    current = op;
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
      case O.setLineCap: state.cap = Number(args[0]) || 0; break;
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
          else if (key === 'LC') state.cap = Number(value) || 0;
          else if (key === 'D') state.dash = Array.from(value?.[0] ?? [], Number).slice(0, 8);
          else if (key === 'CA') state.strokeAlpha = Number(value);
          else if (key === 'ca') state.fillAlpha = Number(value);
          else if (key === 'SMask') state.mask = Boolean(value);
          else if (key === 'BM') state.blend = value !== 'source-over';
          else if (key === 'Font') { state.font = font(String(value?.[0])); state.size = Number(value?.[1]) || 0; }
        }
        break;
      case O.beginText: state.text = identity; state.x = state.y = state.lineX = state.lineY = 0; break;
      case O.endText:
        if (lettersCut && !state.cuts.includes(null)) state.cuts = [...state.cuts, null];
        if (inkedCut) state.hollow = true;
        lettersCut = inkedCut = false;
        break;
      case O.setCharSpacing: state.charSpacing = Number(args[0]) || 0; break;
      case O.setWordSpacing: state.wordSpacing = Number(args[0]) || 0; break;
      case O.setHScale: state.scale = (Number.isFinite(args[0]) ? Number(args[0]) : 100) / 100; break;
      case O.setLeading: state.leading = -(Number(args[0]) || 0); break;
      case O.setFont: state.font = font(String(args[0])); state.size = Number(args[1]) || 0; break;
      case O.setTextRenderingMode: state.mode = Number(args[0]) || 0; break;
      case O.setTextRise: state.rise = Number(args[0]) || 0; break;
      case O.moveText: moveText(Number(args[0]) || 0, Number(args[1]) || 0); break;
      case O.setLeadingMoveText: state.leading = Number(args[1]) || 0; moveText(Number(args[0]) || 0, Number(args[1]) || 0); break;
      case O.setTextMatrix: state.text = matrix(args.length === 6 ? args : args[0]); state.x = state.y = state.lineX = state.lineY = 0; break;
      case O.nextLine: moveText(0, state.leading); break;
      case O.showText: showText(op, args[0], !ink); break;
      case O.clip: case O.eoClip: pendingClip = true; evenOdd = fn === O.eoClip; break;
      case O.paintFormXObjectBegin:
        if (hiddenLayers) break;
        save();
        state.ctm = multiply(state.ctm, matrix(args[0]));
        if (args[1]?.length === 4 && finite(args[1])) boxed(state.ctm, args[1]);
        break;
      case O.paintFormXObjectEnd: if (!hiddenLayers) restore(); break;
      case O.beginGroup: {
        if (hiddenLayers) break;
        save();
        const { bbox, matrix: inner, smask } = args[0] ?? {};
        if (!smask && bbox?.length === 4 && finite(bbox)) boxed(multiply(state.ctm, matrix(inner)), bbox);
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
        // Un trait sans longueur ne se voit que si ses bouts dépassent.
        const dot = !filled && !state.cap && outline.x1 - outline.x0 < 1e-3 && outline.y1 - outline.y0 < 1e-3;
        if (ink && (filled || stroked) && subpaths.length && !dot) {
          const width = state.lineWidth * Math.sqrt(Math.abs(state.ctm[0] * state.ctm[3] - state.ctm[1] * state.ctm[2]));
          const visibleFill = filled && state.fillAlpha * state.groupAlpha >= 0.01, visibleStroke = stroked && state.strokeAlpha * state.groupAlpha >= 0.01;
          const reach = visibleStroke ? width / 2 : 0;
          const place = shown({ x0: outline.x0 - reach, y0: outline.y0 - reach, x1: outline.x1 + reach, y1: outline.y1 + reach });
          if (place && (visibleFill || visibleStroke)) {
            if (paint === O.closeStroke || paint === O.closeFillStroke || paint === O.closeEOFillStroke) subpaths.at(-1)!.closed = true;
            const zoom = Math.hypot(state.ctm[0], state.ctm[1]);
            add({ kind: 'path', op, ...place, subpaths, ...(visibleFill && { fill: state.fill }), ...(visibleStroke && { stroke: state.stroke }), lineWidth: width,
              dash: state.dash.some(length => length > 0) ? state.dash.map(length => length * zoom) : [], alpha: (visibleFill ? state.fillAlpha : state.strokeAlpha) * state.groupAlpha,
              strokeAlpha: state.strokeAlpha * state.groupAlpha, ...within(false),
              blend: state.blend, odd: masked() || nibbled(inset(subpaths, outline)) || visibleFill && state.oddFill || visibleStroke && state.oddStroke });
          }
        }
        if (ink && (filled || stroked)) scopes[scopes.length - 1] ??= op;
        if (clipping) {
          if (filled || stroked) clippers.add(op);
          const cut = cutOf(subpaths, evenOdd);
          state.clip = intersect(state.clip, outline);
          state.window = op;
          if (cut !== undefined) state.cuts = [...state.cuts.slice(-8), state.cuts.length > 8 ? null : cut];
        }
        break;
      }
      case O.shadingFill: case O.rawFillPath: {
        const place = ink && shown(state.clip);
        if (place) add({ kind: 'other', op, ...place, blend: state.blend, alpha: state.fillAlpha * state.groupAlpha, odd: true });
        break;
      }
      default:
        if (ink && paintedImages.has(fn)) {
          // Une image occupe le carré unité. pdf.js réunit plusieurs copies en un geste : chacune garde sa place.
          const alpha = state.fillAlpha * state.groupAlpha;
          if (alpha >= 0.01) for (const place of copies(fn, args)) {
            const seen = shown(rectangle(multiply(state.ctm, place), [0, 0, 1, 1]));
            if (seen) add({ kind: 'image', op, ...seen, alpha, blend: state.blend, odd: masked(), ...(typeof args[0] === 'string' && { image: args[0] }) });
          }
        }
    }
  }
  if (hidden.length) {
    // Écrit deux fois au même endroit, dont une sans encre : la personne le retrouve, rien ne lui manque.
    const spot = (text: string, x: number, y: number) => `${Math.round(x)} ${Math.round(y)} ${text.trim()}`, written = new Set(marks.flatMap(mark => mark.kind === 'text' ? [spot(mark.text, mark.x, mark.y)] : []));
    unseen -= hidden.filter(({ text, x, y }) => written.has(spot(text, x, y))).length;
  }
  return { width, height, marks, masks, clippers, advances, unseen, illegible };
}

/** Gestes à rejouer sans leur encre pour dessiner seulement `kept` : une autre suite d’arguments pour chacun. */
export function inkless(list: OperatorList, kept: ReadonlySet<number>, { masks, clippers, advances }: Pick<PageMarks, 'masks' | 'clippers' | 'advances'>) {
  const swaps = new Map<number, unknown[]>();
  // Un tracé peint et découpant, qui n’est pas de ce reste, découpe encore. Dans un masque, son encre compte : il reste entier.
  for (const op of clippers) if (!kept.has(op) && !masks.has(op)) swaps.set(op, [O.endPath, ...(list.argsArray[op] as unknown[]).slice(1)]);
  // Un texte part d’où finit le précédent du même bloc : celui-ci avance sans encre. Un texte gardé a déjà fait remonter ce qui le précède.
  for (const op of kept) {
    if (list.fnArray[op] !== O.showText) continue;
    for (let before = op - 1; before >= 0 && list.fnArray[before] !== O.beginText; before -= 1) {
      if (list.fnArray[before] !== O.showText) continue;
      if (kept.has(before) || swaps.has(before)) break;
      if (!masks.has(before) && advances.has(before)) swaps.set(before, [[advances.get(before)!]]);
    }
  }
  return swaps;
}
