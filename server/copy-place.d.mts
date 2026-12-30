import type { BoardCanvasBounds } from './board-canvas-bounds.mjs';

type Box = { x: number; y: number; w: number; h: number };
type PlacedBox = Box & { id?: string; type?: string; opacity?: number; rotation?: number; rotationActive?: boolean; turned?: boolean };
export const copyGap: number;
export function copyShift(boxes: readonly Box[], limits?: { bounds?: BoardCanvasBounds | null; zone?: Box; taken?: (shift: { x: number; y: number }, exactly?: boolean) => boolean }): { x: number; y: number };
export function placesTaken(sources: readonly PlacedBox[], others: () => readonly PlacedBox[]): (shift: { x: number; y: number }, exactly?: boolean) => boolean;
