import type { BoardCanvasBounds } from './board-canvas-bounds.mjs';
import type { BoardObject } from '../src/model';

export const imageSizeBatchType: 'op-batch-image-size';
type Bounds = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
export type ImageSizeWitness = Bounds & { id: string; nextW: number; nextH: number };
export type ImageSizeGuard = { observedRevision: number; images: ImageSizeWitness[] };
export function isImageSizeTarget(object: BoardObject | undefined): object is BoardObject & { type: 'image' };
export function imageSizeWithinCanvas(target: Bounds, limits?: BoardCanvasBounds | null): boolean;
export function proportionalImageSize(w: number, h: number, nextW: number, nextH: number): boolean;
