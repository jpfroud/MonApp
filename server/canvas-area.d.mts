import type { BoardCanvasBounds } from './board-canvas-bounds.mjs';
type Box = { x: number; y: number; w: number; h: number };
export function canvasArea(bounds: BoardCanvasBounds): Box;
export function centeredOnCanvas(bounds: BoardCanvasBounds | null | undefined, object: Box): boolean;
export function fitsOnCanvas(bounds: BoardCanvasBounds | null | undefined, object: Box, tolerance?: number): boolean;
