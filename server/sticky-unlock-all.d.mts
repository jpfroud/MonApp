export type StickyUnlockAllPreview = {
  count: number;
  protectedCount: number;
  skippedCount: number;
  limit: number;
  version: string | null;
};
export type StickyUnlockAllInput = { requestId: string; draftScope: string } & (
  { action: 'apply'; expectedVersion: string } | { action: 'undo' | 'redo'; previousId: string }
);
export type StickyUnlockAllReceipt = { requestId: string; firstRevision: number; lastRevision: number; count: number };
