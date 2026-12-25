import type { BoardObject } from './model';

type StickySize = Pick<BoardObject, 'w' | 'h'>;

function storageKey(accountId: string, boardId: string) {
  return `canevif.sticky-size.v1:${JSON.stringify([accountId, boardId])}`;
}

function validDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1e8;
}

export function readStickySize(accountId: string, boardId: string): StickySize | undefined {
  try {
    const raw = window.localStorage.getItem(storageKey(accountId, boardId));
    if (!raw) return;
    const value: { w?: unknown; h?: unknown } | null = JSON.parse(raw);
    if (validDimension(value?.w) && validDimension(value?.h)) return { w: value.w, h: value.h };
  } catch {
    // A blocked or invalid local preference leaves the default size available.
  }
}

export function saveStickySize(accountId: string, boardId: string, { w, h }: StickySize) {
  if (!validDimension(w) || !validDimension(h)) return;
  try {
    window.localStorage.setItem(storageKey(accountId, boardId), JSON.stringify({ w, h }));
  } catch {
    // The open board can still use the confirmed size in memory.
  }
}
