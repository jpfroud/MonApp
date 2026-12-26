export type SketchPoint = [number, number];
export type StickySketch = SketchPoint[][];

export const stickySketchLimits: Readonly<{ coordinate: number; strokes: number; pointsPerStroke: number; points: number }>;
export function normalizeStickySketch(input: unknown): StickySketch;
