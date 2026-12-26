import type { BoardObject } from '../model';

/** Vignette d’un dessin : ses traits, à leur place et dans leur couleur. */
export function SketchPreview({ strokes, widthLimit }: { strokes: readonly BoardObject[]; widthLimit: number }) {
  const margin = Math.max(...strokes.map(({ strokeWidth }) => strokeWidth ?? 2.5)) / 2;
  const x = Math.min(...strokes.map(stroke => stroke.x)) - margin;
  const y = Math.min(...strokes.map(stroke => stroke.y)) - margin;
  const w = Math.max(...strokes.map(stroke => stroke.x + stroke.w)) + margin - x;
  const h = Math.max(...strokes.map(stroke => stroke.y + stroke.h)) + margin - y;
  const scale = Math.min(widthLimit / w, 86 / h);
  return <svg aria-hidden="true" className="presentation-outline-sketch" width={w * scale} height={h * scale} viewBox={`${x} ${y} ${w} ${h}`}>
    {strokes.map(stroke => <polyline key={stroke.id} points={stroke.points?.map(point => `${stroke.x + point.x},${stroke.y + point.y}`).join(' ')}
      fill="none" stroke={stroke.stroke ?? stroke.color ?? '#252446'} strokeWidth={stroke.strokeWidth ?? 2.5} opacity={stroke.opacity ?? 1}
      strokeLinecap="round" strokeLinejoin="round"/>)}
  </svg>;
}
