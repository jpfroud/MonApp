import type { Point } from '../model';
import type { LaserTrail, VisibleLaserTrail } from '../laser-trail';
import { createDelays, createTrack, type Track } from './track.ts';

/** Position d’un morceau dans son tracé : rang de son premier point, et avancée du tracé entier. */
export interface LaserReveal { from: number; track: Track<number> }

const between = (from: number, to: number, share: number) => from + (to - from) * share;
/** Sans heure ni morceau précédent, un tracé commence par ce que dure un envoi. */
const firstPiece = 50;

/** Un tracé arrive par morceaux de plusieurs points : il se découvre à l’allure de la main au lieu d’avancer par bonds. */
export function createLaserReveal() {
  const strokes = new Map<string, { end: number; track: Track<number> }>();
  const nextDelay = createDelays();
  /** Morceaux prêts à montrer. `current` : ceux qui se voient encore, pour oublier les tracés finis. */
  return (batch: readonly (LaserTrail & { at?: number })[], current: readonly VisibleLaserTrail[]) => {
    const arrival = performance.now();
    const seen = new Set(current.map(({ id }) => id));
    for (const id of strokes.keys()) if (!seen.has(id)) strokes.delete(id);
    return batch.map(({ at = arrival, ...trail }) => {
      let stroke = strokes.get(trail.id);
      if (!stroke) strokes.set(trail.id, stroke = { end: 0, track: createTrack(0, at - firstPiece, between, nextDelay()) });
      const from = stroke.end;
      stroke.end += trail.points.length - 1;
      stroke.track.push(stroke.end, at, arrival);
      return { ...trail, reveal: { from, track: stroke.track } satisfies LaserReveal };
    });
  };
}

/** Points déjà découverts à cette heure ; le dernier avance entre deux points reçus. */
export function revealedPoints(points: Point[], reveal: LaserReveal | undefined, now: number) {
  if (!reveal) return points;
  const head = reveal.track.step(now) - reveal.from;
  if (head >= points.length - 1) return points;
  if (head <= 0) return reveal.from ? [] : points.slice(0, 1);
  const whole = Math.floor(head);
  const [from, to] = [points[whole], points[whole + 1]];
  return [...points.slice(0, whole + 1), { x: between(from.x, to.x, head - whole), y: between(from.y, to.y, head - whole) }];
}
