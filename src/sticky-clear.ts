import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { originalStickyLook, originalStickySize, stickyLook, type StickyLook } from '../server/sticky-look.mjs';
import type { StickySketch } from '../server/sticky-sketch.mjs';
import type { BoardObject, BoardOperation } from './model';

type NoteContents = {
  objectId: string;
  text: string;
  tags: string[];
  linkUrl: string | null;
  textFormat: BoardLabelTextFormat | null;
  /** Taille et style observés, remis à zéro avec le contenu ; absents pour un serveur qui l’ignore. */
  look?: StickyLook;
};

/** Texte et croquis d’un post-it, qui se remplacent l’un l’autre. */
export type StickyContent = { text: string; textFormat: BoardLabelTextFormat | null; stickySketch: StickySketch | null };

export type StickyClear = {
  draftScope: string;
  /** Post-it ronds : leur taille d’origine n’est pas celle d’un rectangle. */
  round?: ReadonlySet<string>;
  guard: {
    direction: 'clear' | 'restore';
    observedRevision: number;
    items: NoteContents[];
  } | {
    direction: 'swap';
    observedRevision: number;
    items: [{ objectId: string; before: StickyContent; after: StickyContent }];
  };
};

export function stickyClearIntent(
  notes: readonly BoardObject[], objects: ReadonlyMap<string, BoardObject>,
  formats: ReadonlyMap<string, BoardLabelTextFormat>, draftScope: string, observedRevision: number,
  /** Dit si un post-it peut prendre cette taille : ni zone en grille, ni bord du tableau. Sans elle, seul le contenu s’en va. */
  canResize?: (note: BoardObject, size: { w: number; h: number }) => boolean,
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
    ...(canResize && { look: stickyLook(note, canResize(note, originalStickySize(note))) }),
  }));
  if (!items.some(item => item.text || item.tags.length || item.linkUrl || item.textFormat)) return;
  return { draftScope, round: new Set(notes.flatMap(note => note.shape === 'ellipse' ? [note.id] : [])), guard: { direction: 'clear', observedRevision, items } };
}

export function stickyContent(note: BoardObject, format: BoardLabelTextFormat | null | undefined): StickyContent {
  return { text: note.text ?? '', textFormat: format ?? null, stickySketch: note.stickySketch?.length ? note.stickySketch : null };
}

/** L’étape inverse : elle vide ce qui revient et rend ce qui était parti. */
export function reversedStickyClear(clear: StickyClear): StickyClear {
  const { guard } = clear;
  if (guard.direction === 'swap') {
    const [{ objectId, before, after }] = guard.items;
    return { ...clear, guard: { ...guard, items: [{ objectId, before: after, after: before }] } };
  }
  return { ...clear, guard: { ...guard, direction: guard.direction === 'clear' ? 'restore' : 'clear' } };
}

export function stickyClearOperations({ guard, round }: StickyClear): BoardOperation[] {
  if (guard.direction === 'swap') return guard.items.map(({ objectId, after: { text, stickySketch } }) =>
    ({ id: crypto.randomUUID(), kind: 'update', objectId, patch: { text, stickySketch } }));
  return guard.items.map(({ objectId, text, tags, linkUrl, look }) => ({
    id: crypto.randomUUID(), kind: 'update', objectId,
    patch: guard.direction === 'clear'
      ? { text: '', tags: [], linkUrl: null, ...(look && originalStickyLook(look, round?.has(objectId) ? 'ellipse' : undefined)) }
      : { text, tags, linkUrl, ...look },
  }));
}

/** Revenu à un serveur sans remise à zéro du style, le contenu se rétablit quand même. */
export function withoutStickyLook(clear: StickyClear): StickyClear {
  if (clear.guard.direction === 'swap') return clear;
  return { ...clear, guard: { ...clear.guard, items: clear.guard.items.map(({ look, ...item }) => item) } };
}

export function stickyClearMessage(id: string, operations: BoardOperation[], clear: StickyClear) {
  return JSON.stringify({ type: 'op-batch-sticky-clear', id, draftScope: clear.draftScope, operations, stickyClear: clear.guard });
}

// Restore repeats every value in both the guard and the patch. It bounds either direction.
export function stickyClearFits(id: string, clear: StickyClear, limit: number) {
  if (clear.guard.direction === 'swap') return new TextEncoder().encode(stickyClearMessage(id, stickyClearOperations(clear), clear)).byteLength <= limit;
  const restore: StickyClear = {
    ...clear, guard: { ...clear.guard, direction: 'restore', observedRevision: Number.MAX_SAFE_INTEGER },
  };
  const largest = stickyClearMessage(id, stickyClearOperations(restore), restore);
  return new TextEncoder().encode(largest).byteLength <= limit;
}
