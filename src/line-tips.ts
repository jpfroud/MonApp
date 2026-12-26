import type { LineTip, Point } from './model';

type Curve = readonly [Point, Point, Point, Point];
export type LinePath = { kind: 'polyline'; points: readonly Point[] } | { kind: 'curve'; points: Curve };
/** Contour refermé : son dernier point est le premier. */
export type TipShape = { points: readonly Point[]; filled: boolean };

const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const between = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Début d’une courbe, jusqu’à la fraction `t`. */
function curveUntil([a, b, c, d]: Curve, t: number): Curve {
  const ab = between(a, b, t), bc = between(b, c, t), cd = between(c, d, t);
  const abc = between(ab, bc, t), bcd = between(bc, cd, t);
  return [a, ab, abc, between(abc, bcd, t)];
}

const reversed = (path: LinePath): LinePath => path.kind === 'curve' ? { kind: 'curve', points: [...path.points].reverse() as unknown as Curve }
  : { kind: 'polyline', points: [...path.points].reverse() };

/** Trait raccourci de `length` à son arrivée. */
function shortened(path: LinePath, length: number): LinePath {
  const end = path.points.at(-1)!;
  if (path.kind === 'curve') {
    let near = 0, far = 1;
    // La dernière place assez loin du bout : une courbe peut y revenir.
    for (let step = 63; step > 0; step--) if (apart(curveUntil(path.points, step / 64)[3], end) >= length) { near = step / 64; far = (step + 1) / 64; break; }
    for (let turn = 0; turn < 20; turn++) {
      const middle = (near + far) / 2;
      if (apart(curveUntil(path.points, middle)[3], end) >= length) near = middle; else far = middle;
    }
    return { kind: 'curve', points: curveUntil(path.points, near) };
  }
  const kept = path.points.slice(0, -1);
  while (kept.length > 1 && !apart(kept.at(-1)!, end)) kept.pop();
  const from = kept.at(-1)!, reach = apart(from, end);
  return { kind: 'polyline', points: [...kept, reach ? between(end, from, Math.min(1, length / reach)) : end] };
}

/**
 * Bout varié à l’arrivée du trait : un trait simple (`bar`) ou un contour, et le trait arrêté à son bord.
 * `limit` borne sa longueur sur une ligne courte.
 */
function finishTip(path: LinePath, tip: LineTip, strokeWidth: number, limit: number): { path: LinePath; bar?: readonly Point[]; shape?: TipShape } {
  const end = path.points.at(-1)!;
  const length = Math.min(Math.max(14, 3.5 * strokeWidth) * (tip === 'diamond' ? 1.35 : tip === 'circle' ? 0.8 : 1), limit);
  const cut = shortened(path, length);
  const back = cut.points.at(-1)!;
  const reach = apart(back, end);
  if (!reach) return { path };
  const along = { x: (end.x - back.x) / reach, y: (end.y - back.y) / reach };
  const at = (behind: number, side: number): Point => ({ x: end.x - along.x * behind - along.y * side, y: end.y - along.y * behind + along.x * side });
  if (tip === 'bar') return { path, bar: [at(0, -length / 2), at(0, length / 2)] };
  if (tip === 'circle') {
    const radius = length / 2;
    const points = Array.from({ length: 25 }, (_, step) => at(radius - radius * Math.cos(step * Math.PI / 12), radius * Math.sin(step * Math.PI / 12)));
    return { path: cut, shape: { points, filled: true } };
  }
  const points = tip === 'diamond' ? [at(0, 0), at(length / 2, length * 0.36), at(length, 0), at(length / 2, -length * 0.36), at(0, 0)]
    : [at(0, 0), at(length, length * 0.55), at(length, -length * 0.55), at(0, 0)];
  return { path: cut, shape: { points, filled: tip !== 'open-triangle' } };
}

/** Pose les bouts variés d’un trait. `drawn` est ce qui en reste à tracer entre eux. */
export function tippedLine(path: LinePath, start: LineTip | undefined, end: LineTip | undefined, strokeWidth: number, span: number) {
  const bars: (readonly Point[])[] = [], tips: TipShape[] = [];
  let drawn = path;
  const add = (tip: LineTip) => {
    const made = finishTip(drawn, tip, strokeWidth, span / 3);
    if (made.bar) bars.push(made.bar);
    if (made.shape) tips.push(made.shape);
    return made.path;
  };
  if (end) drawn = add(end);
  if (start) { drawn = reversed(drawn); drawn = reversed(add(start)); }
  return { drawn, bars, tips };
}
