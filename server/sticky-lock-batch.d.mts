export type StickyLockTarget = { objectId: string; locked: boolean; expectedLocked: boolean };
export type StickyLockBatchInput = { requestId: string; draftScope: string; observedRevision: number; items: StickyLockTarget[] };
export type StickyLockBatchReceipt = { requestId: string; firstRevision: number; lastRevision: number };
export const stickyLockBatchLimit: number;
