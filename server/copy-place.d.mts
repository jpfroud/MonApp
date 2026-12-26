import type { BoardCanvasBounds } from './board-canvas-bounds.mjs';

type Box = { x: number; y: number; w: number; h: number };
export const copyGap: number;
export function copyShift(boxes: readonly Box[], limits?: { bounds?: BoardCanvasBounds | null; zone?: Box; taken?: (shift: { x: number; y: number }) => boolean }): { x: number; y: number };
export function placesTaken(sources: readonly Box[], others: () => readonly Box[]): (shift: { x: number; y: number }) => boolean;
