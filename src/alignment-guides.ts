import type { Point } from './model';

export interface GuideBox { x: number; y: number; w: number; h: number }
export interface AlignmentGuide { axis: 'x' | 'y'; position: number; from: number; to: number }

interface Span { from: number; to: number }
interface Bounds { x: Span; y: Span }
interface Anchor extends Span { position: number }
interface SpanEntry { span: Span; furthest: Span }
interface AnchorBucket { position: number; spans: SpanEntry[] }

export interface AlignmentTargets { x: readonly AnchorBucket[]; y: readonly AnchorBucket[] }

interface Snap {
  shift: number;
  distance: number;
  gap: number;
  target: AnchorBucket;
  span: Span;
}

const zero: Point = { x: 0, y: 0 };

function bounds(box: GuideBox, delta: Point = zero): Bounds | null {
  if (!Number.isFinite(box.w) || !Number.isFinite(box.h) || box.w < 0 || box.h < 0) return null;
  const x = box.x + delta.x;
  const y = box.y + delta.y;
  const right = x + box.w;
  const bottom = y + box.h;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(right) || !Number.isFinite(bottom)) return null;
  return { x: { from: x, to: right }, y: { from: y, to: bottom } };
}

function anchorPositions({ from, to }: Span): number[] {
  return from === to ? [from] : [from, from + (to - from) / 2, to];
}

function indexAnchors(anchors: Anchor[]): AnchorBucket[] {
  anchors.sort((left, right) => left.position - right.position || left.from - right.from || left.to - right.to);
  const buckets: AnchorBucket[] = [];
  for (const anchor of anchors) {
    let bucket = buckets.at(-1);
    if (!bucket || bucket.position !== anchor.position) {
      bucket = { position: anchor.position, spans: [] };
      buckets.push(bucket);
    }
    const previous = bucket.spans.at(-1)?.furthest;
    bucket.spans.push({ span: anchor, furthest: previous && previous.to >= anchor.to ? previous : anchor });
  }
  return buckets;
}

export function buildAlignmentTargets(boxes: readonly GuideBox[]): AlignmentTargets {
  const x: Anchor[] = [];
  const y: Anchor[] = [];
  for (const box of boxes) {
    const candidate = bounds(box);
    if (!candidate) continue;
    for (const position of anchorPositions(candidate.x)) x.push({ ...candidate.y, position });
    for (const position of anchorPositions(candidate.y)) y.push({ ...candidate.x, position });
  }
  return { x: indexAnchors(x), y: indexAnchors(y) };
}

function lowerBound<T>(entries: readonly T[], value: number, coordinate: (entry: T) => number): number {
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (coordinate(entries[middle]) < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

const positionOf = (bucket: AnchorBucket) => bucket.position;
const startOf = (entry: SpanEntry) => entry.span.from;
const spanGap = (left: Span, right: Span) => Math.max(0, left.from - right.to, right.from - left.to);

function closestSpan(spans: readonly SpanEntry[], moved: Span): Span {
  const index = lowerBound(spans, moved.from, startOf);
  // Spans starting before the moved box can overlap it even when many later spans end earlier.
  const before = spans[index - 1]?.furthest;
  const after = spans[index]?.span;
  return before && (!after || spanGap(before, moved) <= spanGap(after, moved)) ? before : after;
}

function nearestSnap(moved: Span, across: Span, targets: readonly AnchorBucket[], tolerance: number): Snap | null {
  let best: Snap | null = null;
  for (const position of anchorPositions(moved)) {
    const index = lowerBound(targets, position, positionOf);
    for (const target of [targets[index - 1], targets[index]]) {
      if (!target) continue;
      const shift = target.position - position;
      const distance = Math.abs(shift);
      if (distance > tolerance || (best && distance > best.distance)) continue;
      const span = closestSpan(target.spans, across);
      const gap = spanGap(span, across);
      if (best && distance === best.distance && (gap > best.gap || (gap === best.gap && target.position >= best.target.position))) continue;
      best = { shift, distance, gap, target, span };
    }
  }
  return best;
}

function guide(axis: 'x' | 'y', snap: Snap, across: Span): AlignmentGuide {
  return {
    axis, position: snap.target.position,
    from: Math.min(snap.span.from, across.from), to: Math.max(snap.span.to, across.to),
  };
}

export function alignMovement(box: GuideBox, delta: Point, targets: AlignmentTargets, tolerance: number): { delta: Point; guides: AlignmentGuide[] } {
  if (!Number.isFinite(tolerance) || tolerance < 0 || !bounds(box)) return { delta, guides: [] };
  const moved = bounds(box, delta);
  if (!moved) return { delta, guides: [] };

  const x = nearestSnap(moved.x, moved.y, targets.x, tolerance);
  const y = nearestSnap(moved.y, moved.x, targets.y, tolerance);
  if (!x && !y) return { delta, guides: [] };

  const aligned = { x: delta.x + (x?.shift ?? 0), y: delta.y + (y?.shift ?? 0) };
  const finalBounds = bounds(box, aligned);
  if (!finalBounds) return { delta, guides: [] };
  const guides: AlignmentGuide[] = [];
  if (x) guides.push(guide('x', x, finalBounds.y));
  if (y) guides.push(guide('y', y, finalBounds.x));
  return { delta: aligned, guides };
}
