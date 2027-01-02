import { frameHierarchyLimits } from '../../server/frame-hierarchy.mjs';
import { normalizeBoardTextFormat, type BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import type { BoardObject } from '../model';
import { boxOf, isEmpty, TooComplexPage, type Box, type ImageMark, type Mark, type PageMarks, type PathMark, type Subpath, type TextMark } from './marks.ts';
import { flatten, outlineOf, ringOf, turn, type Outline } from './shapes.ts';
import { inReadingOrder, joinBlocks, joinLines, lineText, most, onBoard, writeBlock, type TextLine, type Written } from './text-lines.ts';

/**
 * Des marques d’une page vers des objets modifiables. Module pur. Rien ne disparaît en silence : une marque devient un objet,
 * le détail d’un objet (ombre, contour, pointe), ou rejoint un « reste », que l’appelant dessine en image à la même place.
 */
export type Leftover = { ops: number[]; box: Box; /** Rang de la dernière marque : sa couche. */ op: number; picture: boolean; /** Bloc d’une icône : ses dessins restent ensemble, et à part des voisines. */ drawing?: number; /** Son image montrerait ce que la page cache : un cadre vide. */ hollow?: boolean; /** Zone qui le contient. */ parent?: string; link?: string };
export type RebuiltObject = BoardObject & { op: number };
export type Rebuilt = { objects: RebuiltObject[]; formats: { objectId: string; format: BoardLabelTextFormat }[]; leftovers: Leftover[]; counts: Counts;
  /** Textes libres dont chaque ligne est entière : rien ne doit y passer à la ligne. */ unwrapped: string[];
  /** Parmi eux, ceux que le PDF écrit dans une boîte à eux : ils n’en sortent pas. */ bounded: [id: string, share: number][];
  /** Distance du haut de chaque texte libre droit à sa première ligne d’écriture. */ baselines: [id: string, down: number][] };
export type Counts = { sticky: number; shape: number; text: number; line: number; area: number; picture: number; frozen: number; shadow: number; unseen: number; simplified: number; cutText: number;
  /** Textes où une lettre illisible manque. */ illegible: number; /** Textes de la couleur de leur fond. */ faint: number; /** Textes écrits plus petit pour tenir dans leur forme. */ smaller: number; /** Notes et tampons ajoutés au PDF, non repris. */ notes: number };

type Shape = Outline & { mark: PathMark; op: number; fill?: string; stroke?: string; lineWidth: number; dash: number[]; opacity: number; strokeOpacity: number; shadow: boolean; area: boolean; /** Largeur offerte au texte, si le PDF la donne. */ room?: number; lines: TextLine[]; id: string };
type Line = { mark: PathMark; points: [number, number][]; curved: boolean; start: boolean; end: boolean; op: number };
type Placed = { box: Box; op: number };

export const rebuildLimits = Object.freeze({ leftovers: 300, points: 2000, text: 8192, comparisons: 40_000_000 });
const contains = (outer: Box, inner: Box, slack = 0) => inner.x0 >= outer.x0 - slack && inner.y0 >= outer.y0 - slack && inner.x1 <= outer.x1 + slack && inner.y1 <= outer.y1 + slack;
const overlaps = (a: Box, b: Box, slack = 0) => a.x0 <= b.x1 + slack && a.x1 >= b.x0 - slack && a.y0 <= b.y1 + slack && a.y1 >= b.y0 - slack;
const grown = (box: Box, by: number): Box => ({ x0: box.x0 - by, y0: box.y0 - by, x1: box.x1 + by, y1: box.y1 + by });
const middle = ({ x0, y0, x1, y1 }: Box) => [(x0 + x1) / 2, (y0 + y1) / 2] as const;
const side = ({ x0, y0, x1, y1 }: Box) => Math.min(x1 - x0, y1 - y0);
const longSide = ({ x0, y0, x1, y1 }: Box) => Math.max(x1 - x0, y1 - y0);
const surface = ({ x0, y0, x1, y1 }: Box) => Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
const median = (values: number[]) => values.length ? [...values].sort((a, b) => a - b)[values.length >> 1] : undefined;
const luminance = (color: string) => [1, 3, 5].reduce((sum, at, index) => sum + Number.parseInt(color.slice(at, at + 2), 16) * [0.299, 0.587, 0.114][index], 0);
const isGrey = (color: string) => { const parts = [1, 3, 5].map(at => Number.parseInt(color.slice(at, at + 2), 16)); return Math.max(...parts) - Math.min(...parts) < 40; };

/** Cases d’une grille : plusieurs milliers d’objets se comparent à leurs voisins seulement. */
class Grid<T extends Placed> {
  private cells = new Map<string, T[]>();
  private large: T[] = [];
  private readonly step: number;
  private readonly page: Box;
  private readonly budget: { left: number };
  constructor(step: number, page: Box, budget: { left: number }) { this.step = Math.max(1, step); this.page = page; this.budget = budget; }
  add(item: T) {
    const [x0, y0, x1, y1] = this.range(item.box);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 64) { this.large.push(item); return; }
    for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) {
      const key = `${x},${y}`, cell = this.cells.get(key);
      if (cell) cell.push(item); else this.cells.set(key, [item]);
    }
  }
  /** Rien n’est rangé hors de la page : un cadre démesuré ne fait pas parcourir des milliards de cases. */
  private range({ x0, y0, x1, y1 }: Box) {
    const { page, step } = this, within = (value: number, low: number, high: number) => Math.floor(Math.min(high + step, Math.max(low - step, value)) / step);
    return [within(x0, page.x0, page.x1), within(y0, page.y0, page.y1), within(x1, page.x0, page.x1), within(y1, page.y0, page.y1)];
  }
  /** Des milliers de formes empilées se comparent toutes entre elles : le compte s’arrête avant que la page ne se fige. */
  private spend(count: number) { this.budget.left -= count + 1; if (this.budget.left < 0) throw new TooComplexPage(); }
  at(x: number, y: number): T[] { return this.near({ x0: x, y0: y, x1: x, y1: y }); }
  near(box: Box): T[] {
    const [x0, y0, x1, y1] = this.range(box), found = new Set<T>(this.large.filter(item => overlaps(item.box, box)));
    this.spend(this.large.length);
    for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) {
      const cell = this.cells.get(`${x},${y}`) ?? [];
      this.spend(cell.length);
      for (const item of cell) if (overlaps(item.box, box)) found.add(item);
    }
    return [...found];
  }
}

const boxOfOutline = ({ x, y, w, h, angle }: Outline): Box => {
  if (!angle) return { x0: x, y0: y, x1: x + w, y1: y + h };
  return boxOf([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].flatMap(corner => {
    const [dx, dy] = turn(corner as [number, number], angle);
    return [x + w / 2 + dx, y + h / 2 + dy];
  }));
};
/** Place d’un point dans le repère redressé d’une forme. */
const inside = ({ x, y, w, h, angle }: Outline, px: number, py: number) => {
  const [dx, dy] = turn([px - x - w / 2, py - y - h / 2], -angle);
  return { x: dx + w / 2, y: dy + h / 2 };
};
const lineBox = ({ u0, u1, v, size, angle }: TextLine) => boxOf([[u0, v - size * 0.8], [u1, v - size * 0.8], [u0, v + size * 0.2], [u1, v + size * 0.2]]
  .flatMap(([u, across]) => { const { x, y } = onBoard(u, across, angle); return [x, y]; }));

export function rebuild(page: PageMarks, { id, isShadow = () => false, links = [], comparisons = rebuildLimits.comparisons, blocks = false }: {
  /** Identifiant d’un objet neuf. */ id: () => string;
  /** Vrai si les points de cette image sont ceux d’une ombre : gris, à demi transparents. */ isShadow?: (mark: ImageMark) => boolean;
  /** Adresses que le PDF pose sur la page. */ links?: readonly { box: Box; url: string }[];
  /** Vrai si le générateur donne à chaque objet son bloc « q … Q » et à chaque texte son repère, comme PDFKit. */ blocks?: boolean;
  /** Comparaisons permises : moins pour une analyse que personne n’a demandée. */ comparisons?: number;
}): Rebuilt {
  const counts: Counts = { sticky: 0, shape: 0, text: 0, line: 0, area: 0, picture: 0, frozen: 0, shadow: 0, unseen: page.unseen, simplified: 0, cutText: 0, illegible: page.illegible, faint: 0, smaller: 0, notes: 0 };
  const whole: Box = { x0: 0, y0: 0, x1: page.width, y1: page.height };
  const shapes: Shape[] = [], lines: Line[] = [], texts: TextMark[] = [], rest: Mark[] = [], heads: { box: Box; op: number; mark: PathMark; points: [number, number][]; used: boolean }[] = [];
  const strokesUnder: { box: Box; op: number; mark: PathMark; used: boolean }[] = [];

  const budget = { left: comparisons };
  // Une icône faite d’un disque et d’un dessin, dans un même bloc : une seule image, et non une ellipse et un reste séparés.
  const drawings = new Map<number, number>(), painted = merged(page.marks);
  if (blocks) {
    const gathered = (key: (mark: Mark) => number | undefined) => {
      const groups = new Map<number, Mark[]>();
      for (const mark of painted) { const at = key(mark); if (at === undefined) continue; const list = groups.get(at); if (list) list.push(mark); else groups.set(at, [mark]); }
      return groups;
    };
    // Tous les tracés d’une même petite découpe, chacun dans son bloc, si aucun texte n’y est écrit.
    for (const [window, list] of gathered(({ window }) => window)) {
      if (list.length < 2 || list.length > 64 || !list.every(({ kind }) => kind === 'path')) continue;
      const box = boxOf(list.flatMap(({ box: { x0, y0, x1, y1 } }) => [x0, y0, x1, y1]));
      if (longSide(box) > 400 || (budget.left -= page.marks.length) < 0) continue;
      const written = page.marks.some(({ kind, op, box: seen }) => { const [x, y] = middle(seen); return kind === 'text' && op > list[0].op && contains(box, { x0: x, y0: y, x1: x, y1: y }); });
      if (!written) for (const { op } of list) drawings.set(op, window);
    }
    const inside = gathered(({ block }) => block);
    const holders = new Set(page.marks.map(mark => mark.within));
    for (const [block, list] of inside) {
      // Une forme qui porte un texte ou d’autres objets n’est pas une icône.
      if (list.some(({ op }) => holders.has(op)) || list.length < 2 || list.length > 64 || !list.every(mark => mark.kind === 'path' && mark.fill && !mark.cut)) continue;
      const box = boxOf(list.flatMap(({ box: { x0, y0, x1, y1 } }) => [x0, y0, x1, y1]));
      if (longSide(box) <= 400 && list.some(mark => mark.kind === 'path' && !ringOf(mark) && (mark.subpaths.length > 1 || !outlineOf(mark.subpaths[0])))) for (const { op } of list) if (!drawings.has(op)) drawings.set(op, block);
    }
  }

  // 1. Reconnaître chaque tracé.
  for (const seen of painted) {
    // Un surligneur se mêle à ce qu’il couvre ; ici, rien ne se mêle : à demi transparent, il laisse encore lire.
    const mark = seen.kind === 'path' && seen.blend ? { ...seen, blend: false, alpha: seen.alpha * 0.5, strokeAlpha: seen.strokeAlpha * 0.5 } : seen;
    if (seen.blend) counts.simplified += 1;
    if (mark.kind === 'text') { texts.push(mark); continue; }
    if (mark.kind !== 'path' || mark.odd || drawings.has(mark.op)) { rest.push(mark); continue; }
    readPath(mark);
  }

  /** Le même dessin opaque peint deux fois de suite n’est qu’un objet ; le second passage est celui qui porte le texte. */
  function merged(marks: readonly Mark[]) {
    const kept: Mark[] = [], renamed = new Map<number, number>();
    for (const mark of marks) {
      const last = kept.at(-1);
      if (last && mark.kind === 'path' && last.kind === 'path' && twin(last, mark)) { renamed.set(last.op, mark.op); kept[kept.length - 1] = mark; } else kept.push(mark);
    }
    if (!renamed.size) return kept;
    const final = (op: number) => { let next = op; while (renamed.has(next)) next = renamed.get(next)!; return next; };
    return kept.map(mark => mark.within !== undefined && renamed.has(mark.within) ? { ...mark, within: final(mark.within) } : mark);
  }
  function twin(a: PathMark, b: PathMark) {
    const near = (one: number, two: number) => Math.abs(one - two) < 0.05;
    return Boolean(a.fill) && a.fill === b.fill && a.stroke === b.stroke && a.alpha >= 0.99 && b.alpha >= 0.99 && (!a.stroke || a.strokeAlpha >= 0.99 && b.strokeAlpha >= 0.99 && near(a.lineWidth, b.lineWidth))
      && !a.odd && !b.odd && !a.blend && !b.blend && !a.hollow && !b.hollow && a.cut === b.cut && near(a.box.x0, b.box.x0) && near(a.box.y0, b.box.y0) && near(a.box.x1, b.box.x1) && near(a.box.y1, b.box.y1) && a.subpaths.length === b.subpaths.length
      && a.subpaths.every((path, index) => {
        const other = b.subpaths[index];
        return near(path.x, other.x) && near(path.y, other.y) && path.segments.length === other.segments.length
          && path.segments.every(({ to }, at) => to.length === other.segments[at].to.length && to.every((value, rank) => near(value, other.segments[at].to[rank])));
      });
  }

  function lineOf(mark: PathMark, path: Subpath) {
    const points = flatten(path, path.segments.length < 4 ? 24 : 8).map(([x, y]): [number, number] => [x, y]);
    const curved = path.segments.some(({ curve }) => curve);
    const box = boxOf(points.flat());
    if (!curved && points.length === 3 && longSide(box) <= Math.max(24, 12 * mark.lineWidth)) heads.push({ box, op: mark.op, mark, points, used: false });
    else if (!curved && points.length === 2 && points[0][1] === points[1][1] && mark.dash.length === 0) strokesUnder.push({ box, op: mark.op, mark, used: false });
    else lines.push({ mark, points, curved, start: false, end: false, op: mark.op });
  }

  function readPath(mark: PathMark) {
    const { fill, stroke, subpaths, box } = mark;
    if (mark.cut && !contains(whole, box) || mark.cut && subpaths.length > 1) { rest.push(mark); return; }
    if (!fill && stroke) {
      const chain = mark.cut ? undefined : dashes(mark);
      if (chain) { lines.push(chain); return; }
      if (subpaths.length > 64) { rest.push(mark); return; }
      const closed = subpaths.length === 1 && (subpaths[0].closed || isLoop(subpaths[0])) ? outlineOf(subpaths[0]) : undefined;
      if (closed && !mark.cut) {
        // Le contour d’une forme qui vient d’être remplie : le même objet.
        const twin = shapes.at(-1);
        if (twin && !twin.stroke && twin.fill && Math.abs(twin.angle - closed.angle) < 0.5 && closeTo(twin, closed, Math.max(1, mark.lineWidth))) {
          Object.assign(twin, { x: closed.x, y: closed.y, w: closed.w, h: closed.h, stroke, strokeOpacity: mark.strokeAlpha, lineWidth: mark.lineWidth, dash: mark.dash });
          return;
        }
        addShape(mark, closed, undefined, stroke, mark.lineWidth);
        return;
      }
      if (mark.cut) rest.push(mark);
      else for (const path of subpaths) lineOf(mark, path);
      return;
    }
    if (!fill) return;
    const ring = ringOf(mark);
    if (ring && !mark.cut) {
      const twin = shapes.at(-1);
      if (twin && !twin.stroke && twin.fill && closeTo(twin, ring.outline, 2 * ring.width + 1)) {
        Object.assign(twin, { ...ring.outline, shape: twin.shape, stroke: fill, strokeOpacity: mark.alpha, lineWidth: ring.width, dash: [] });
        return;
      }
      addShape(mark, ring.outline, undefined, fill, ring.width);
      return;
    }
    if (subpaths.length > 1) {
      const chain = mark.cut || stroke ? undefined : filledDashes(mark);
      if (chain) lines.push(chain); else rest.push(mark);
      return;
    }
    const outline = outlineOf(subpaths[0]);
    if (!outline) { rest.push(mark); return; }
    // Un rectangle coupé par un bord reste un rectangle : ce qui s’en voit.
    const seen = mark.cut && outline.shape === 'rectangle' && !outline.angle ? { ...outline, x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0 } : outline;
    if (mark.cut && seen === outline) { rest.push(mark); return; }
    const thin = Math.min(seen.w, seen.h), long = Math.max(seen.w, seen.h);
    if (!stroke && seen.shape === 'rectangle' && thin <= 6 && long >= 6 * thin && long > 0) {
      const along = seen.w >= seen.h ? [seen.w / 2, 0] as const : [0, seen.h / 2] as const, [dx, dy] = turn(along, seen.angle);
      const cx = seen.x + seen.w / 2, cy = seen.y + seen.h / 2;
      const points: [number, number][] = [[cx - dx, cy - dy], [cx + dx, cy + dy]];
      const drawn: PathMark = { ...mark, fill: undefined, stroke: fill, lineWidth: thin, dash: [] };
      if (points[0][1] === points[1][1]) strokesUnder.push({ box: boxOf(points.flat()), op: mark.op, mark: drawn, used: false });
      else lines.push({ mark: drawn, points, curved: false, start: false, end: false, op: mark.op });
      return;
    }
    if (!mark.dash.length && Math.max(seen.w, seen.h) <= 28 && subpaths[0].segments.length <= 5 && ['triangle', 'chevron', 'rectangle', 'diamond'].includes(seen.shape)) {
      const points = flatten(subpaths[0]).map(([x, y]): [number, number] => [x, y]);
      if (seen.shape !== 'rectangle') { heads.push({ box: boxOf(points.flat()), op: mark.op, mark, points, used: false }); return; }
    }
    addShape(mark, seen, fill, stroke, mark.lineWidth);
  }

  /** Des tirets écrits un à un, à intervalles réguliers : le trait qu’ils dessinent. */
  function dashes(mark: PathMark): Line | undefined {
    const { subpaths } = mark;
    if (subpaths.length < 4 || subpaths.length > 20_000 || mark.dash.length) return;
    const pieces = subpaths.map(path => flatten(path, 4).map(([x, y]): [number, number] => [x, y]));
    const length = (points: [number, number][]) => points.slice(1).reduce((sum, [x, y], index) => sum + Math.hypot(x - points[index][0], y - points[index][1]), 0);
    const marks = pieces.map(length), usualMark = median(marks)!, gaps = pieces.slice(1).map(([[x, y]], index) => Math.hypot(x - pieces[index].at(-1)![0], y - pieces[index].at(-1)![1])), usualGap = median(gaps)!;
    if (!(usualGap > 0) || usualGap > 6 * Math.max(usualMark, mark.lineWidth) || gaps.some(gap => gap > 1.3 * usualGap + 0.1) || marks.some(size => size > 1.3 * usualMark + 0.1)) return;
    // Chaque tiret prolonge le précédent ; des lignes parallèles, non.
    const follows = pieces.slice(1).filter(([[x, y]], index) => {
      const last = pieces[index], [ex, ey] = last.at(-1)!, [bx, by] = last.at(-2)!, long = Math.hypot(ex - bx, ey - by) * Math.hypot(x - ex, y - ey);
      return long > 0 && ((ex - bx) * (x - ex) + (ey - by) * (y - ey)) / long > 0.8;
    }).length;
    if (follows < 0.7 * (pieces.length - 1)) return;
    const points = pieces.flat(), curved = subpaths.some(({ segments }) => segments.some(({ curve }) => curve));
    return { mark: { ...mark, dash: [usualMark, usualGap] }, points: withoutFlats(points), curved, start: false, end: false, op: mark.op };
  }
  /** Les mêmes tirets, remplis un à un comme de petits rectangles ; celui d’un coude est plié. */
  function filledDashes(mark: PathMark): Line | undefined {
    const { subpaths } = mark;
    if (subpaths.length < 4 || subpaths.length > 20_000) return;
    const pieces = subpaths.map(path => {
      const box = boxOf(flatten(path, 2).flat()), [cx, cy] = middle(box), outline = path.segments.some(({ curve }) => curve) ? undefined : outlineOf(path);
      if (outline?.shape !== 'rectangle') return { cx, cy };
      const [dx, dy] = turn(outline.w >= outline.h ? [outline.w / 2, 0] : [0, outline.h / 2], outline.angle);
      return { cx, cy, dx, dy, thin: Math.min(outline.w, outline.h), long: Math.max(outline.w, outline.h) };
    });
    const straight = pieces.filter(piece => piece.thin !== undefined), thin = median(straight.map(piece => piece.thin!)) ?? 0, long = median(straight.map(piece => piece.long!)) ?? 0;
    if (straight.length < 0.3 * pieces.length || thin > 12 || straight.some(piece => piece.thin! > 1.3 * thin + 0.1 || piece.long! > 1.3 * long + 0.1)) return;
    const steps = pieces.slice(1).map(({ cx, cy }, index) => Math.hypot(cx - pieces[index].cx, cy - pieces[index].cy)), usualStep = median(steps)!;
    if (usualStep < long || usualStep > 7 * long || steps.some(size => size > 1.4 * usualStep + 0.1)) return;
    if (long > 1.2 * thin) {
      const follows = pieces.slice(1).filter(({ cx, cy }, index) => {
        const { dx, dy, cx: px, cy: py } = pieces[index], length = dx === undefined ? 0 : Math.hypot(dx, dy!) * Math.hypot(cx - px, cy - py);
        return !length || Math.abs(dx! * (cx - px) + dy! * (cy - py)) / length > 0.8;
      }).length;
      if (follows < 0.7 * steps.length) return;
    } else if (thin > 4) return;
    const points: [number, number][] = [];
    /** Rang du prochain tiret droit après chacun. */
    const following = new Array<number>(pieces.length).fill(pieces.length);
    for (let index = pieces.length - 2; index >= 0; index -= 1) following[index] = pieces[index + 1].dx !== undefined ? index + 1 : following[index + 1];
    let last: typeof pieces[number] | undefined;
    for (const [index, piece] of pieces.entries()) {
      if (piece.dx === undefined) {
        const next = pieces[following[index]];
        const cross = last && next ? last.dx! * next.dy! - last.dy! * next.dx! : 0;
        // Un tiret plié occupe le coude : là où se croisent les droites d’avant et d’après.
        const t = last && next && Math.abs(cross) > 0.1 ? ((next.cx - last.cx) * next.dy! - (next.cy - last.cy) * next.dx!) / cross : undefined;
        const corner = t === undefined ? undefined : [last!.cx + t * last!.dx!, last!.cy + t * last!.dy!] as [number, number];
        points.push(corner && Math.hypot(corner[0] - piece.cx, corner[1] - piece.cy) < 2 * usualStep ? corner : [piece.cx, piece.cy]);
        continue;
      }
      const forward = points.length ? points.at(-1)! : pieces[index + 1] ? [2 * piece.cx - pieces[index + 1].cx, 2 * piece.cy - pieces[index + 1].cy] : [piece.cx, piece.cy];
      const way = (piece.cx - forward[0]) * piece.dx + (piece.cy - forward[1]) * piece.dy! < 0 ? -1 : 1;
      points.push([piece.cx - way * piece.dx, piece.cy - way * piece.dy!], [piece.cx + way * piece.dx, piece.cy + way * piece.dy!]);
      last = piece;
    }
    const kept = withoutFlats(points);
    return { mark: { ...mark, fill: undefined, stroke: mark.fill, lineWidth: thin, dash: [long, Math.max(0, usualStep - long)] }, points: kept, curved: kept.length > 8, start: false, end: false, op: mark.op };
  }
  /** Seuls les coudes comptent : les bouts de tirets sur une même droite ne sont pas des points du trait. */
  function withoutFlats(points: [number, number][]) {
    const bends: [number, number][] = [];
    for (const [index, point] of points.entries()) {
      const before = bends.at(-1), after = points[index + 1];
      if (before && after) {
        const reach = Math.hypot(after[0] - before[0], after[1] - before[1]);
        if (!reach || Math.abs((after[0] - before[0]) * (point[1] - before[1]) - (after[1] - before[1]) * (point[0] - before[0])) / reach < 0.3) continue;
      }
      bends.push(point);
    }
    return bends;
  }
  function isLoop({ x, y, segments }: Subpath) {
    const [ex, ey] = segments.at(-1)!.to.slice(-2);
    return segments.length > 2 && Math.hypot(ex - x, ey - y) < 0.5;
  }
  function closeTo(a: Outline, b: Outline, slack: number) {
    return Math.abs(a.x - b.x) <= slack && Math.abs(a.y - b.y) <= slack && Math.abs(a.x + a.w - b.x - b.w) <= slack && Math.abs(a.y + a.h - b.y - b.h) <= slack;
  }
  function addShape(mark: PathMark, outline: Outline, fill: string | undefined, stroke: string | undefined, lineWidth: number) {
    shapes.push({ ...outline, mark, op: mark.op, fill, stroke, lineWidth, dash: mark.dash, opacity: fill ? mark.alpha : 1, strokeOpacity: fill && !mark.stroke ? 1 : fill ? mark.strokeAlpha : mark.alpha, shadow: false, area: false, lines: [], id: id() });
  }

  // 2. Les ombres suivent leur objet : une image ou une forme grise et légère, juste sous une forme pleine à peine plus petite.
  const step = Math.max(60, longSide(whole) / 200);
  const grid = <T extends Placed>() => new Grid<T>(step, whole, budget);
  const filled = grid<Shape & Placed>();
  const withBox = new Map<Shape, Box>();
  const boxed = (shape: Shape) => { let box = withBox.get(shape); if (!box) withBox.set(shape, box = boxOfOutline(shape)); return box; };
  for (const shape of shapes) if (shape.fill && shape.opacity > 0.3) filled.add(Object.assign(shape, { box: boxed(shape) }));
  const shadowOf = (box: Box, op: number) => filled.near(box).find(shape => {
    const core = boxed(shape), reach = 0.4 * side(core) + 6;
    return shape.op > op && contains(grown(core, reach), box) && surface(box) < 3 * surface(core) && surface({ x0: Math.max(core.x0, box.x0), y0: Math.max(core.y0, box.y0), x1: Math.min(core.x1, box.x1), y1: Math.min(core.y1, box.y1) }) > 0.6 * surface(core);
  });
  const solid = shapes.filter(shape => {
    if (!shape.fill || shape.stroke || shape.opacity > 0.45 || !isGrey(shape.fill) || luminance(shape.fill) > 110) return true;
    const owner = shadowOf(boxed(shape), shape.op);
    if (!owner) return true;
    owner.shadow = true;
    counts.shadow += 1;
    return false;
  });
  const kept = rest.filter(mark => {
    if (mark.kind === 'image' ? !isShadow(mark) : !(mark.kind === 'path' && mark.fill && (mark.alpha < 0.45 || mark.odd) && isGrey(mark.fill) && luminance(mark.fill) < 110)) return true;
    const owner = shadowOf(mark.box, mark.op);
    if (!owner) return true;
    owner.shadow = true;
    counts.shadow += 1;
    return false;
  });

  // 3. Le fond de la page : blanc, il va de soi ; coloré, il devient une zone qui porte tout.
  const drawn = solid.filter(shape => !(shape.shape === 'rectangle' && shape.fill && luminance(shape.fill) > 240 && isGrey(shape.fill) && !shape.stroke && contains(boxed(shape), whole, 1)));

  // 4. Où tombe chaque ligne de texte : la forme la plus haute sous elle.
  const under = grid<Placed & { shape?: Shape }>();
  for (const shape of drawn) under.add({ box: boxed(shape), op: shape.op, shape });
  for (const mark of kept) under.add({ box: mark.box, op: mark.op });
  /** `opaque` : la première qui cache vraiment ce qui est dessous. */
  function holder(box: Box, op: number, opaque = false) {
    const [x, y] = middle(box);
    let top: (Placed & { shape?: Shape }) | undefined;
    for (const candidate of under.at(x, y)) {
      if (candidate.op >= op || top && candidate.op < top.op) continue;
      const { shape } = candidate;
      if (opaque && !(shape?.fill && shape.opacity > 0.5)) continue;
      if (shape) {
        const at = inside(shape, x, y);
        if (at.x < 0 || at.y < 0 || at.x > shape.w || at.y > shape.h) continue;
      }
      top = candidate;
    }
    return top?.shape;
  }

  const addresses = grid<Placed & { url: string }>();
  for (const [op, { box, url }] of links.entries()) addresses.add({ box, op, url });
  const markBox = (mark: TextMark) => {
    const turnBy = mark.angle, [dx, dy] = turn([mark.width, 0], turnBy), [ux, uy] = turn([0, -mark.size * 0.7], turnBy);
    return boxOf([mark.x, mark.y, mark.x + dx, mark.y + dy, mark.x + ux, mark.y + uy, mark.x + dx + ux, mark.y + dy + uy]);
  };
  const lowest = grid<Placed & { item: typeof strokesUnder[number] }>();
  for (const item of strokesUnder) lowest.add({ box: grown(item.box, 0.5), op: item.op, item });
  /** Un trait fin sous des mots, ou à travers eux, est leur mise en forme. Il se compare à la ligne entière : un PDF écrit parfois lettre à lettre. */
  const decorations = new Map<typeof strokesUnder[number], 'underline' | 'strike'>();
  if (strokesUnder.length) for (const line of joinLines(texts, () => undefined, undefined, blocks)) {
    if (Math.abs(line.angle) > 0.5) continue;
    for (const { item } of lowest.near({ x0: line.u0, y0: line.v - line.size * 0.5, x1: line.u1, y1: line.v + line.size * 0.35 })) {
      const { box } = item, down = (box.y0 - line.v) / line.size;
      if (item.used || item.mark.lineWidth > 0.2 * line.size || box.x0 < line.u0 - 0.3 * line.size || box.x1 > line.u1 + 0.3 * line.size) continue;
      const kind = down > 0 && down < 0.3 ? 'underline' as const : down < -0.15 && down > -0.45 ? 'strike' as const : undefined;
      if (!kind) continue;
      item.used = true;
      decorations.set(item, kind);
    }
  }
  /** Coupe un morceau aux bouts du trait qui le souligne en partie. */
  function parted(mark: TextMark): TextMark[] | undefined {
    const { stops, text, x, width, size } = mark;
    if (!decorations.size || !stops || stops.length !== text.length || Math.abs(mark.angle) > 0.5) return;
    const cuts = new Set<number>();
    for (const { item } of lowest.near({ x0: x, y0: mark.y - size * 0.5, x1: x + width, y1: mark.y + size * 0.35 })) {
      if (!decorations.has(item)) continue;
      for (const edge of [item.box.x0, item.box.x1]) {
        if (edge < x + 0.1 * size || edge > x + width - 0.1 * size) continue;
        // Par moitiés : une ligne peut compter des centaines de milliers de lettres.
        let low = 0, high = stops.length - 1;
        while (low < high) { const half = (low + high) >> 1; if (stops[half] + x < edge) low = half + 1; else high = half; }
        const index = low > 0 && Math.abs(stops[low - 1] + x - edge) < Math.abs(stops[low] + x - edge) ? low - 1 : low;
        if (index > 0 && !/\p{M}/u.test(text[index]) && !/[\udc00-\udfff]/u.test(text[index])) cuts.add(index);
      }
    }
    if (!cuts.size) return;
    const bounds = [0, ...[...cuts].sort((a, b) => a - b), text.length];
    return bounds.slice(1).map((end, at) => {
      const start = bounds[at], from = stops[start], part = text.slice(start, end), space = /\s/u.exec(part)?.index;
      const to = end < text.length ? stops[end] : width;
      return { ...mark, text: part, x: x + from, width: to - from, word: space ? stops[start + space] - from : to - from, open: space === undefined, stops: undefined };
    });
  }
  function underlined(mark: TextMark) {
    const url = links.length ? addresses.at(...middle(markBox(mark))).sort((a, b) => a.op - b.op)[0]?.url : undefined, found: { underline?: boolean; strike?: boolean; link?: string } = { ...(url && { link: url }) };
    if (Math.abs(mark.angle) > 0.5) return found;
    const x = mark.x + mark.width / 2;
    for (const { item } of lowest.near({ x0: x, y0: mark.y - mark.size * 0.5, x1: x, y1: mark.y + mark.size * 0.35 })) {
      const kind = decorations.get(item);
      if (kind) found[kind] = true;
    }
    return found;
  }

  /** La boîte d’un texte dit à qui il est : presque celle d’une forme, il lui appartient ; bien à lui, il est libre. */
  function holderOf(mark: TextMark) {
    const found = holder(markBox(mark), mark.op), { frame } = mark;
    if (!frame) return found;
    const [x, y] = middle(frame);
    let best: Shape | undefined;
    for (const { shape, op } of under.at(x, y)) {
      if (!shape || op >= mark.op || best && op < best.op) continue;
      const box = boxed(shape), slack = 3 + shape.lineWidth + 0.02 * side(box);
      if (contains(grown(box, 1), frame) && frame.x0 - box.x0 <= slack && frame.y0 - box.y0 <= slack && box.x1 - frame.x1 <= slack && box.y1 - frame.y1 <= slack) best = shape;
    }
    if (best || !found) return best;
    const box = boxed(found), [cx, cy] = middle(box), w = box.x1 - box.x0, h = box.y1 - box.y0;
    return contains(frame, box, 1) || Math.abs(x - cx) < 0.05 * w && Math.abs(y - cy) < 0.05 * h && frame.x1 - frame.x0 > 0.6 * w ? found : undefined;
  }

  const byHolder = new Map<Shape | undefined, TextMark[]>();
  for (const mark of texts) {
    const shape = holderOf(mark);
    const list = byHolder.get(shape);
    if (list) list.push(mark); else byHolder.set(shape, [mark]);
  }
  for (const item of strokesUnder) if (!item.used) lines.push({ mark: item.mark, points: [[item.box.x0, item.box.y0], [item.box.x1, item.box.y0]], curved: false, start: false, end: false, op: item.op });

  // 5. Zones : un rectangle droit qui contient plusieurs objets de taille ordinaire.
  const usual = median([...byHolder.keys()].flatMap(shape => shape ? [Math.min(shape.w, shape.h)] : [])) ?? 0;
  const crowd = new Map<Shape, number>();
  const parents = grid<Shape & Placed>();
  for (const shape of drawn) if (!shape.angle && (shape.shape === 'rectangle' || shape.shape === 'rounded-rectangle')) parents.add(Object.assign(shape, { box: boxed(shape) }));
  const parentsOf = (box: Box, op: number, self?: Shape) => parents.near(box).filter(shape => shape !== self && shape.op < op && contains(boxed(shape), box, 1) && surface(boxed(shape)) > 1.3 * surface(box))
    .sort((a, b) => surface(boxed(a)) - surface(boxed(b)));
  for (const { box, op, self } of [...drawn.map(shape => ({ box: boxed(shape), op: shape.op, self: shape as Shape | undefined })), ...kept.map(mark => ({ box: mark.box, op: mark.op, self: undefined }))]) {
    if (side(box) < Math.max(8, 0.4 * usual)) continue;
    const parent = parentsOf(box, op, self)[0];
    if (!parent) continue;
    crowd.set(parent, (crowd.get(parent) ?? 0) + 1);
    // L’arbre du PDF confirme ce que la place laisse deviner : un seul objet suffit alors.
    if (self?.mark.within === parent.mark.op && side(boxed(parent)) > 1.4 * side(box)) parent.area = true;
  }
  for (const [shape, number] of crowd) if (number >= 2 || [...parentsOf(boxed(shape), shape.op, shape)].length === 0 && number >= 1 && Math.min(shape.w, shape.h) > 2.5 * usual && usual > 0) shape.area = true;

  // 6. Textes : dans leur forme, ou libres.
  const free: TextLine[] = [], framed: { lines: TextLine[]; frame: Box }[] = [];
  const across = (a: TextLine, b: TextLine) => Math.abs(a.v - b.v) < 0.3 * Math.min(a.size, b.size) ? a.u0 - b.u0 : a.v - b.v;
  /** Deux textes distincts côte à côte, comme les libellés d’une rangée d’icônes. */
  const neighbours = (lines: readonly TextLine[]) => blocks && [...lines].sort(across).some((line, index, all) => index > 0 && line.home !== all[index - 1].home && Math.abs(line.v - all[index - 1].v) < 0.3 * line.size);
  /** Un texte qui a sa propre boîte reste d’un bloc ; les autres se regroupent à vue. */
  function release(marks: readonly TextMark[]) {
    const boxes = new Map<string, TextMark[]>();
    for (const mark of marks) {
      const { frame } = mark, key = frame && !mark.angle ? [frame.x0, frame.y0, frame.x1, frame.y1].map(value => value.toFixed(1)).join() : '';
      const list = boxes.get(key);
      if (list) list.push(mark); else boxes.set(key, [mark]);
    }
    for (const [key, list] of boxes) {
      const lines = joinLines(list, parted, underlined, blocks), { frame } = list[0];
      const steps = [...lines].sort(across), close = steps.every((line, index) => !index || line.v - steps[index - 1].v < 3 * line.size);
      if (key && frame && lines.length && close && !neighbours(steps) && frame.x1 - frame.x0 < 0.9 * page.width) {
        // Un texte par taille, chacun à sa place : un objet n’en a qu’une.
        for (const line of steps) {
          const last = framed.at(-1), before = last?.frame === frame ? last.lines.at(-1)! : undefined;
          if (before && Math.max(before.size, line.size) <= 1.2 * Math.min(before.size, line.size)) last!.lines.push(line);
          else framed.push({ lines: [line], frame });
        }
      }
      else for (const line of lines) free.push(line);
    }
  }
  for (const [shape, marks] of byHolder) {
    if (!shape || shape.area) { release(marks); continue; }
    // Dans une forme, tout ce qui s’y écrit est à elle, et se lit selon sa place : un lien est parfois peint après les lignes qui le suivent.
    const joined = joinLines(blocks ? inReadingOrder(marks) : marks, parted, underlined);
    const flat = joined.every(({ angle }) => Math.abs(((angle - shape.angle) % 360 + 540) % 360 - 180) < 1.5);
    const height = joined.reduce((sum, { size }) => sum + size * 1.6, 0), spread = most(joined.map(({ v }) => v)) + most(joined.map(({ v }) => -v));
    const sizes = most(joined.map(({ size }) => size)) / -most(joined.map(({ size }) => -size));
    const fits = joined.every(line => {
      const box = lineBox(line);
      return shape.angle !== 0 || contains(boxed(shape), box, 0.6 * line.size);
    });
    // Des lignes très écartées ne sont pas un texte mais plusieurs : chacune garde sa place.
    if (!flat || !fits || spread > 2.2 * height) { release(marks); continue; }
    shape.lines = joined.sort(across);
    // Un titre et un corps de tailles différentes : une forme n’a qu’une taille, deux textes libres les gardent.
    if (sizes > 1.2) {
      // Un petit titre et un nombre énorme : une carte, même ombrée, et non un post-it.
      if (sizes > 1.6 || !isNote(shape)) { shape.lines = []; release(marks); continue; }
      counts.simplified += 1;
    }
    shape.room = marks[0].frame && !shape.angle && contains(grown(boxed(shape), 1), marks[0].frame) ? Math.min(marks[0].frame.x1 - marks[0].frame.x0 - 13, 0.97 * (marks[0].frame.x1 - marks[0].frame.x0)) : undefined;
    // Le tableau centre le texte d’une forme en hauteur : écrit tout en haut ou tout en bas, il garde sa place à part.
    const [first, last] = [shape.lines[0], shape.lines.at(-1)!], centre = inside(shape, ...(({ x, y }) => [x, y] as [number, number])(onBoard(first.u0, (first.v - first.size * 0.7 + last.v) / 2, first.angle))).y;
    if (!isNote(shape) && Math.abs(centre - shape.h / 2) > Math.max(0.25 * shape.h, first.size)) { shape.lines = []; release(marks); }
  }

  // 7. Pointes de flèches : elles rejoignent le bout du trait qu’elles touchent.
  const tips = grid<Placed & { head: typeof heads[number] }>();
  for (const head of heads) tips.add({ box: grown(head.box, 1), op: head.op, head });
  for (const line of lines) {
    if (line.points.length < 2 || isSmall(line)) continue;
    for (const end of ['start', 'end'] as const) {
      const [x, y] = end === 'end' ? line.points.at(-1)! : line.points[0];
      const from = end === 'end' ? line.points.at(-2)! : line.points[1];
      const reach = 2 + line.mark.lineWidth;
      const tip = tips.near(grown({ x0: x, y0: y, x1: x, y1: y }, reach)).find(({ head }) => !head.used && Math.abs(luminance(head.mark.fill ?? head.mark.stroke ?? '#000000') - luminance(line.mark.stroke!)) < 40
        && longSide(head.box) <= Math.max(28, 14 * line.mark.lineWidth));
      if (!tip) continue;
      tip.head.used = true;
      line[end] = true;
      line.op = Math.max(line.op, tip.op);
      // Le trait s’arrête souvent au dos de la pointe : le bout de la flèche est son sommet le plus lointain.
      const length = Math.hypot(x - from[0], y - from[1]) || 1, ux = (x - from[0]) / length, uy = (y - from[1]) / length;
      const forward = Math.max(0, ...tip.head.points.map(point => (point[0] - x) * ux + (point[1] - y) * uy));
      if (forward > 0.5) line.points[end === 'end' ? line.points.length - 1 : 0] = [x + ux * forward, y + uy * forward];
    }
  }
  function isSmall({ points }: Line) { return longSide(boxOf(points.flat())) < 3; }
  // Un petit angle tracé qui ne termine aucun trait reste un trait ; plein, un dessin.
  for (const { used, mark, points, op } of heads) if (!used) { if (mark.fill) kept.push(mark); else lines.push({ mark, points, curved: false, start: false, end: false, op }); }

  // 8. Objets.
  const objects: RebuiltObject[] = [], formats: Rebuilt['formats'] = [], unwrapped: string[] = [], bounded: Rebuilt['bounded'] = [], baselines: Rebuilt['baselines'] = [];
  const faded = (color: string, value: number) => value < 0.99 ? color + Math.round(value * 255).toString(16).padStart(2, '0') : color;
  const link = (box: Box) => links.length ? addresses.at(...middle(box)).sort((a, b) => a.op - b.op)[0]?.url : undefined;
  const opacity = (value: number) => value < 0.99 ? { opacity: Math.round(value * 100) / 100 } : {};
  const pattern = (dash: number[], width: number) => !dash.length ? {} : { linePattern: dash[0] <= 1.6 * width ? 'dotted' as const : 'dashed' as const };
  const linked = (box: Box) => { const linkUrl = link(box); return linkUrl ? { linkUrl } : {}; };

  /** Des mots en lien gardent le leur, un passage après l’autre ; l’objet entier ne le porte que s’il n’a pas de mots, ou si tout un texte libre y mène. */
  const spokenLink = (written: Written | undefined, box: Box) => written?.runs.some(run => run.link) ? {} : linked(box);
  function wholeLink(written: Written) {
    const url = written.runs[0]?.link, covered = written.runs.reduce((sum, run) => sum + (run.link === url ? run.end - run.start : 0), 0);
    if (!url || covered < written.text.trim().length) return {};
    for (const run of written.runs) delete run.link;
    written.runs = written.runs.filter(run => Object.keys(run).length > 2);
    return { linkUrl: url };
  }

  function wording(objectId: string, written: Written) {
    let { text, runs } = written;
    if (text.length > rebuildLimits.text) {
      text = text.slice(0, rebuildLimits.text).replace(/\p{Cs}$/u, '');
      runs = [];
      counts.cutText += 1;
    }
    if (runs.length) {
      try {
        const format = normalizeBoardTextFormat({ version: 1, label: { basis: text, runs } }, { kind: 'label', text });
        if (format) formats.push({ objectId, format });
      } catch { counts.simplified += 1; }
    }
    return { text, fontSize: Math.max(1, written.size), textColor: written.color, fontWeight: written.bold ? 'bold' as const : 'normal' as const, ...(written.italic && { fontStyle: 'italic' as const }) };
  }

  const notes = drawn.filter(shape => isNote(shape) && shape.opacity > 0.3);
  const noteSizes = new Set(notes.map(({ w, h }) => `${Math.round(w / 2)} ${Math.round(h / 2)}`));
  function isNote(shape: Shape) {
    if (shape.area || !shape.fill || shape.stroke && luminance(shape.stroke) < luminance(shape.fill) - 90 || !['rectangle', 'rounded-rectangle', 'ellipse'].includes(shape.shape)) return false;
    const ratio = shape.w / shape.h;
    if (ratio < 0.4 || ratio > 3 || Math.min(shape.w, shape.h) < Math.max(12, 0.35 * usual)) return false;
    if (shape.shadow && (shape.lines.length > 0 || luminance(shape.fill) < 250)) return true;
    // Un post-it vide, coloré et sans contour, se reconnaît à ses proportions : carré, ou 5 sur 3, celles mesurées sur un export réel.
    if (!shape.stroke && shape.shape !== 'ellipse' && (Math.abs(ratio - 1) < 0.02 || Math.abs(ratio - 5 / 3) < 0.03) && !isGrey(shape.fill) && luminance(shape.fill) > 90) return true;
    // Sans ombre ni contour : un fond clair et coloré, avec des mots.
    return !shape.stroke && shape.shape !== 'ellipse' && shape.lines.length > 0 && luminance(shape.fill) > 90 && !(isGrey(shape.fill) && luminance(shape.fill) > 235);
  }
  const headings = grid<Placed & { line: TextLine }>();
  for (const line of free) headings.add({ box: lineBox(line), op: line.op, line });
  for (const { lines: [line] } of framed) headings.add({ box: lineBox(line), op: line.op, line });
  const noteSet = new Set(notes);
  const largest = (box: Box) => parentsOf(box, Infinity).find(({ area }) => area);

  for (const shape of drawn) {
    const { x, y, w, h, angle, fill, stroke, dash, lineWidth } = shape, box = boxed(shape);
    // Fond et trait ont chacun leur opacité ; celle d’un objet entier pâlirait aussi son texte.
    const base = { id: shape.id, op: shape.op, x, y, w, h }, paint = fill && faded(fill, shape.opacity), edge = stroke && faded(stroke, shape.strokeOpacity);
    // Un trait de largeur nulle reste le plus fin visible.
    const border = Math.min(32, Math.max(0.75, lineWidth));
    if (shape.area) {
      // Le plus grand et le plus près du coin ; celui d’un rectangle posé dans la zone n’est pas le sien.
      const title = headings.near({ ...box, y1: box.y0 + 0.2 * h }).map(({ line }) => ({ line, at: lineBox(line) }))
        .filter(({ line, at }) => contains(box, at, 2) && at.y0 - box.y0 < 0.2 * h && at.y0 - box.y0 < 4 * line.size && !parentsOf(at, line.op, shape).some(other => surface(boxed(other)) < 0.8 * surface(box)))
        .sort((a, b) => Math.hypot(a.at.x0 - box.x0, a.at.y0 - box.y0) / a.line.size - Math.hypot(b.at.x0 - box.x0, b.at.y0 - box.y0) / b.line.size)[0]?.line;
      objects.push({ ...base, type: 'frame', shape: 'rectangle', text: title ? lineText(title).trim().slice(0, 200) : '', frameTitleHidden: true, fill: paint ?? '#00000000',
        ...(edge ? { stroke: edge, strokeWidth: border, ...pattern(dash, lineWidth) } : { strokeWidth: 0 }) });
      counts.area += 1;
      continue;
    }
    const note = noteSet.has(shape) || Boolean(fill && !stroke && (shape.shape === 'rectangle' || shape.shape === 'rounded-rectangle') && noteSizes.has(`${Math.round(w / 2)} ${Math.round(h / 2)}`));
    const turned = !angle ? {} : ['rectangle', 'rounded-rectangle', 'ellipse'].includes(shape.shape) ? { rotation: angle, rotationActive: true } : { rotation: angle, turned: true };
    const written = shape.lines.length ? writeBlock(shape.lines, shape.room ?? 0.82 * w) : undefined;
    if (shape.lines.length) checkInk(shape.lines);
    const align = written && alignment(shape, written);
    const words = written ? { ...wording(shape.id, written), textAlign: align } : {};
    if (note) {
      objects.push({ ...base, type: 'sticky', shape: shape.shape === 'ellipse' ? 'ellipse' : 'rectangle', fill: paint!, ...turned, text: '', ...words, ...(edge && { stroke: edge, strokeWidth: border }), ...spokenLink(written, box) });
      counts.sticky += 1;
    } else {
      const ellipse = shape.shape === 'ellipse';
      objects.push({ ...base, type: ellipse ? 'ellipse' : 'rect', ...(!ellipse && { shape: shape.shape }), fill: paint ?? '#00000000',
        ...(edge ? { stroke: edge, strokeWidth: border } : { stroke: paint ?? '#00000000', strokeWidth: 0 }), ...turned, ...words, ...spokenLink(written, box) });
      if (dash.length) counts.simplified += 1;
      counts.shape += 1;
    }
  }

  function close(ink: string, paper: string) { return [1, 3, 5].every(at => Math.abs(Number.parseInt(ink.slice(at, at + 2), 16) - Number.parseInt(paper.slice(at, at + 2), 16)) < 16); }
  /** Un texte libre pris sur la même couleur ne se lisait pas dans le PDF ; il pourrait se lire ici. */
  function checkInk(lines: readonly TextLine[]) {
    const lost = lines.some(line => {
      const paper = holder(lineBox(line), line.op, true)?.fill ?? '#ffffff';
      return line.pieces.some(({ color, text }) => text.trim() && close(color, paper));
    });
    if (lost) counts.faint += 1;
  }
  /** Marges de chaque côté du texte : égales, il est centré. */
  function alignment(shape: Shape, written: Written) {
    const [cx] = [inside(shape, 0, 0).x];
    const edges = shape.lines.map(line => {
      const from = onBoard(line.u0, line.v, line.angle), to = onBoard(line.u1, line.v, line.angle);
      return [inside(shape, from.x, from.y).x, shape.w - inside(shape, to.x, to.y).x] as const;
    });
    if (Number.isNaN(cx)) return written.align;
    const uneven = most(edges.map(([left, right]) => Math.abs(left - right)));
    if (uneven <= Math.max(3, 0.08 * shape.w)) return 'center';
    return shape.lines.length > 1 ? edged(written.align, edges, shape.w) : edges[0][0] <= edges[0][1] ? 'left' : 'right';
  }

  /** Un texte aligné d’un côté touche la marge de ce côté ; sinon, une ligne un peu décalée, par un tiret en fin de ligne, ne change pas un texte centré. */
  function edged(align: Written['align'], edges: readonly (readonly [number, number])[], width: number) {
    const reach = 12 + 0.06 * width;
    return align === 'right' && edges.some(([, right]) => right > reach) || align === 'left' && edges.every(([left]) => left > reach) && edges.some(([left, right]) => Math.abs(left - right) <= 3) ? 'center' as const : align;
  }

  for (const { lines: known, frame } of framed) {
    const width = frame.x1 - frame.x0, written = writeBlock(known, Math.min(width - 13, 0.97 * width)), { size } = known[0];
    const margins = known.map(({ u0, u1 }) => [u0 - frame.x0, frame.x1 - u1] as const), uneven = most(margins.map(([left, right]) => Math.abs(left - right)));
    checkInk(known);
    const textAlign = uneven <= Math.max(3, 0.05 * width) ? 'center' as const : margins.every(([left]) => left <= 8 + 0.03 * width) ? 'left' as const : margins.every(([, right]) => right <= 8 + 0.03 * width) ? 'right' as const : edged(written.align, margins, width);
    const objectId = id(), top = known[0].v - size * 1.05;
    baselines.push([objectId, known[0].v - top]);
    objects.push({ id: objectId, op: most(known.map(({ op }) => op)), ...opacity(known[0].alpha), type: 'text', x: frame.x0, y: top, w: width, h: known.at(-1)!.v - top + size * 0.45, ...wholeLink(written), ...wording(objectId, written), textAlign });
    if (written.text.split('\n').filter(Boolean).length === known.length) unwrapped.push(objectId);
    bounded.push([objectId, known.length > 1 && known.length === written.text.split('\n').filter(Boolean).length ? reached(known, width) : 1]);
    counts.text += 1;
  }
  /** Part de la boîte que la plus longue ligne occupe dans le PDF, avec un peu d’air. */
  function reached(lines: readonly TextLine[], width: number) { return Math.min(1, (most(lines.map(({ u0, u1 }) => u1 - u0)) + 0.25 * lines[0].size) / width); }
  for (const block of joinBlocks(free.sort((a, b) => a.op - b.op))) {
    const written = writeBlock(block.lines), { angle, size, lines: written0 } = block;
    checkInk(written0);
    const u0 = -most(written0.map(line => -line.u0)), u1 = most(written0.map(line => line.u1)), first = written0[0].v, last = written0.at(-1)!.v;
    // Un peu de large : la police du tableau n’a pas la largeur de celle du PDF.
    const spare = Math.max(size * 0.5, (u1 - u0) * 0.08), pad = written.align === 'left' ? [0, 2 * spare] : written.align === 'right' ? [2 * spare, 0] : [spare, spare];
    const w = u1 - u0 + pad[0] + pad[1], h = last - first + size * 1.5, centre = onBoard(u0 - pad[0] + w / 2, first - size + h / 2, angle);
    const objectId = id(), rotation = ((angle + 180) % 360 + 360) % 360 - 180;
    if (Math.abs(rotation) <= 0.5) baselines.push([objectId, first - (centre.y - h / 2)]);
    objects.push({ id: objectId, op: most(written0.map(line => line.op)), ...opacity(written0[0].alpha), type: 'text', x: centre.x - w / 2, y: centre.y - h / 2, w, h, ...wholeLink(written), ...wording(objectId, written), textAlign: written.align,
      ...(Math.abs(rotation) > 0.5 && { rotation, rotationActive: true }) });
    if (written.text.split('\n').filter(Boolean).length === written0.length) unwrapped.push(objectId);
    if (written0.length > 1) bounded.push([objectId, reached(written0, w)]);
    counts.text += 1;
  }

  const anchors = grid<Shape & Placed>();
  for (const shape of drawn) if (!shape.area && Math.min(shape.w, shape.h) >= 12) anchors.add(Object.assign(shape, { box: boxed(shape) }));
  function anchor([x, y]: [number, number], line: Line) {
    const reach = 6 + 2 * line.mark.lineWidth;
    let best: { shape: Shape; gap: number } | undefined;
    for (const shape of anchors.near(grown({ x0: x, y0: y, x1: x, y1: y }, reach))) {
      const at = inside(shape, x, y);
      const gap = Math.max(-at.x, at.x - shape.w, -at.y, at.y - shape.h);
      const slanted = !['rectangle', 'rounded-rectangle'].includes(shape.shape);
      if (gap > reach || gap < -(slanted ? 0.5 * Math.min(shape.w, shape.h) : reach)) continue;
      if (!best || Math.abs(gap) < Math.abs(best.gap)) best = { shape, gap };
    }
    return best?.shape;
  }
  for (const line of lines) {
    const { mark, points, curved, start, end } = line, box = boxOf(points.flat());
    if (points.length === 2 && mark.lineWidth > 32 && !start && !end) {
      // Plus épais que le plus gros trait du tableau : une bande.
      const [[ax, ay], [bx, by]] = points, w = Math.hypot(bx - ax, by - ay), h = mark.lineWidth, angle = Math.atan2(by - ay, bx - ax) * 180 / Math.PI, upright = Math.abs(Math.abs(angle) - 90) < 0.1, flat = Math.abs(angle) < 0.1 || Math.abs(angle) > 179.9;
      const [wide, high] = upright ? [h, w] : [w, h];
      objects.push({ id: id(), op: line.op, type: 'rect', shape: 'rectangle', x: (ax + bx - wide) / 2, y: (ay + by - high) / 2, w: wide, h: high, fill: faded(mark.stroke!, mark.alpha), stroke: '#00000000', strokeWidth: 0, ...(!upright && !flat && { rotation: angle, rotationActive: true }) });
      counts.shape += 1;
      continue;
    }
    const [from, to] = [anchor(points[0], line), anchor(points.at(-1)!, line)];
    const attached = from && to && from !== to || (start || end) && (from || to) && from !== to;
    const style = { stroke: mark.stroke!, strokeWidth: Math.min(32, Math.max(0.5, mark.lineWidth)), ...pattern(mark.dash, mark.lineWidth), ...opacity(mark.alpha) };
    const objectId = id(), straight = points.length === 2;
    if (attached || straight || start || end) {
      const [a, b] = [points[0], points.at(-1)!], x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
      objects.push({ id: objectId, op: line.op, type: attached ? 'connector' : start || end ? 'arrow' : 'line', x, y, w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]),
        points: [a, b].map(([px, py]) => ({ x: px - x, y: py - y })), ...style, lineRoute: straight ? 'straight' : curved ? 'curve' : 'elbow',
        lineStartArrow: start ? 'arrow' : 'none', lineEndArrow: end ? 'arrow' : 'none',
        ...(attached && { lineAnchors: 'outline' as const, ...(from && { fromId: from.id }), ...(to && { toId: to.id }) }) });
      if (!straight) counts.simplified += 1;
    } else {
      const every = Math.ceil(points.length / rebuildLimits.points);
      const sampled = points.filter((_, index) => index % every === 0 || index === points.length - 1);
      objects.push({ id: objectId, op: line.op, type: 'pen', x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0, points: sampled.map(([px, py]) => ({ x: px - box.x0, y: py - box.y0 })), ...style, linePattern: undefined });
      if (mark.dash.length) counts.simplified += 1;
    }
    counts.line += 1;
  }
  for (const object of objects) if (object.linePattern === undefined) delete object.linePattern;

  // 9. Restes : chaque image seule, les tracés voisins ensemble.
  const leftovers = gather(kept.filter(({ box }) => !isEmpty(box)), drawings, objects, new Grid<Placed>(step, whole, { left: comparisons }));
  for (const { picture } of leftovers) counts[picture ? 'picture' : 'frozen'] += 1;

  // 10. Couches, puis zones parentes, dans les limites d’un tableau.
  objects.sort((a, b) => a.op - b.op);
  const areas = new Map(drawn.filter(({ area }) => area).map(shape => [shape.id, shape]));
  const root = new Map<string, { id: string; depth: number }>(), members = new Map<string, number>();
  const placed = [...objects.map(object => ({ op: object.op, object, leftover: undefined, box: { x0: object.x, y0: object.y, x1: object.x + object.w, y1: object.y + object.h } })),
    ...leftovers.map(leftover => ({ op: leftover.op, object: undefined, leftover, box: leftover.box }))].sort((a, b) => a.op - b.op);
  for (const { object, leftover, box: seen } of placed) {
    const own = object && areas.get(object.id);
    const box = own ? boxed(own) : seen;
    if (leftover) leftover.link = link(box);
    const parent = own ? parentsOf(box, own.op, own).find(({ area }) => area) : largest(box);
    const above = parent && root.get(parent.id);
    if (parent && above && above.depth + 1 < frameHierarchyLimits.depth && (members.get(above.id) ?? 1) < frameHierarchyLimits.members) {
      if (object) object.frameParentId = parent.id;
      else leftover!.parent = parent.id;
      members.set(above.id, (members.get(above.id) ?? 1) + 1);
      if (own) root.set(own.id, { id: above.id, depth: above.depth + 1 });
    } else if (own) root.set(own.id, { id: own.id, depth: 0 });
  }
  return { objects, formats, leftovers, counts, unwrapped, bounded, baselines };
}

/** Restes à rendre en images : une seule par dessin, et jamais plus que la limite. */
function gather(marks: readonly Mark[], drawings: ReadonlyMap<number, number>, objects: readonly RebuiltObject[], between: Grid<Placed>): Leftover[] {
  const sorted = [...marks].sort((a, b) => a.op - b.op), drawingOf = ({ op }: Mark) => drawings.get(op);
  let slack = 4, clusters: Leftover[] = [];
  for (const { x, y, w, h, op } of objects) between.add({ box: { x0: x, y0: y, x1: x + w, y1: y + h }, op });
  // Un autre reste posé entre deux dessins compte aussi : réunis, ils passeraient par-dessus.
  for (const { box, op } of sorted) between.add({ box, op });
  const union = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
  try { for (const loose of [false, false, true, true, true]) {
    clusters = [];
    for (const mark of sorted) {
      const near = clusters.slice(-12).reverse().find(cluster => Boolean(cluster.hollow) === Boolean(mark.hollow) && (drawingOf(mark) !== undefined && cluster.drawing === drawingOf(mark) || (loose || cluster.drawing === undefined && drawingOf(mark) === undefined) && (loose || mark.kind !== 'image' && !cluster.picture) && overlaps(cluster.box, mark.box, slack)
        // Un objet reconnu entre les deux, au même endroit, garderait sa couche : ne pas les réunir par-dessus lui.
        && !between.near(union(cluster.box, mark.box)).some(({ op }) => op > cluster.op && op < mark.op)));
      if (near) {
        near.ops.push(mark.op);
        near.op = mark.op;
        near.picture &&= mark.kind === 'image';
        near.box = union(near.box, mark.box);
      } else clusters.push({ ops: [mark.op], box: { ...mark.box }, op: mark.op, picture: mark.kind === 'image', ...(mark.hollow && { hollow: true }), ...(drawingOf(mark) !== undefined && { drawing: drawingOf(mark) }) });
    }
    if (clusters.length <= rebuildLimits.leftovers) return clusters;
    slack *= 6;
  } } catch (error) {
    if (!(error instanceof TooComplexPage)) throw error;
    clusters = sorted.map(mark => ({ ops: [mark.op], box: { ...mark.box }, op: mark.op, picture: mark.kind === 'image', ...(mark.hollow && { hollow: true }) }));
  }
  if (clusters.length <= rebuildLimits.leftovers) return clusters;
  // Dernier recours : tout ce qui dépasse tient dans une seule image, au fond, plutôt que de manquer.
  const extra = clusters.splice(rebuildLimits.leftovers - 1);
  const box = extra.reduce((all, { box }) => union(all, box), extra[0].box);
  return [...clusters, { ops: extra.flatMap(({ ops }) => ops), box, op: extra[0].op, picture: false, ...(extra.some(({ hollow }) => hollow) && { hollow: true }) }];
}
