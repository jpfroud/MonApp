import type { BoardObject } from '../src/model';
import type { BoardCanvasBounds } from './board-canvas-bounds.mjs';

export function isSelectionLockTarget(object: BoardObject, bounds?: BoardCanvasBounds | null): boolean;
export type StickyLockTarget = { objectId: string; locked: boolean; expectedLocked: boolean };
export type StickyLockBatchInput = { requestId: string; draftScope: string; observedRevision: number; items: StickyLockTarget[]; selection?: true };
export type StickyLockBatchReceipt = { requestId: string; firstRevision: number; lastRevision: number };
export const stickyLockBatchLimit: number;
