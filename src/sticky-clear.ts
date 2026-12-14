import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import type { BoardObject, BoardOperation } from './model';

type NoteContents = {
  objectId: string;
  text: string;
  tags: string[];
  linkUrl: string | null;
  textFormat: BoardLabelTextFormat | null;
};

export type StickyClear = {
  draftScope: string;
  guard: {
    direction: 'clear' | 'restore';
    observedRevision: number;
    items: NoteContents[];
  };
};

export function stickyClearIntent(
  notes: readonly BoardObject[], objects: ReadonlyMap<string, BoardObject>,
  formats: ReadonlyMap<string, BoardLabelTextFormat>, draftScope: string, observedRevision: number,
): StickyClear | undefined {
  if (!notes.length || notes.length > 200 || notes.some(note => note.type !== 'sticky' || note.locked
    || note.opacity === 0 || note.w <= 0 || note.h <= 0 || objects.get(note.id) !== note)) return;
  const ids = new Set(notes.map(note => note.id));
  if (ids.size !== notes.length) return;
  const groups = new Set(notes.flatMap(note => note.groupId ? [note.groupId] : []));
  if (groups.size) {
    for (const object of objects.values()) {
      if (object.groupId && groups.has(object.groupId) && !ids.has(object.id)) return;
    }
  }
  const items = notes.map(note => ({
    objectId: note.id, text: note.text ?? '', tags: note.tags ?? [], linkUrl: note.linkUrl ?? null,
    textFormat: formats.get(note.id) ?? null,
  }));
  if (!items.some(item => item.text || item.tags.length || item.linkUrl || item.textFormat)) return;
  return { draftScope, guard: { direction: 'clear', observedRevision, items } };
}

export function stickyClearOperations({ guard }: StickyClear): BoardOperation[] {
  return guard.items.map(({ objectId, text, tags, linkUrl }) => ({
    id: crypto.randomUUID(), kind: 'update', objectId,
    patch: guard.direction === 'clear' ? { text: '', tags: [], linkUrl: null } : { text, tags, linkUrl },
  }));
}

export function stickyClearMessage(id: string, operations: BoardOperation[], clear: StickyClear) {
  return JSON.stringify({ type: 'op-batch-sticky-clear', id, draftScope: clear.draftScope, operations, stickyClear: clear.guard });
}

// Restore repeats every value in both the guard and the patch. It bounds either direction.
export function stickyClearFits(id: string, clear: StickyClear, limit: number) {
  const restore: StickyClear = {
    ...clear, guard: { ...clear.guard, direction: 'restore', observedRevision: Number.MAX_SAFE_INTEGER },
  };
  const largest = stickyClearMessage(id, stickyClearOperations(restore), restore);
  return new TextEncoder().encode(largest).byteLength <= limit;
}
