import { isConnectionLine } from './connection-line.ts';
import { normalizeStickySketch } from '../server/sticky-sketch.mjs';
import type { BoardObject, SyncedFrameItem, SyncedFramePreview } from './model.ts';

export type FrameProjectionVersion = 1 | 2 | 3 | 4 | 5;

export function previousSyncedFrameProjection(status: number, version: FrameProjectionVersion): FrameProjectionVersion | undefined {
  if (status !== 400) return;
  if (version === 5) return 4;
  if (version === 4) return 3;
  if (version === 3) return 2;
  if (version === 2) return 1;
}

export function readSyncedFrameIdRanks(input: unknown, count: number): number[] | undefined {
  if (!Array.isArray(input) || input.length !== count) return;
  const ranks = [...input];
  if (new Set(ranks).size !== count || !ranks.every(rank => Number.isSafeInteger(rank) && rank >= 0 && rank < count)) return;
  return ranks;
}

export function readSyncedFrameSketches(input: unknown, items: readonly SyncedFrameItem[]): SyncedFramePreview['stickySketches'] {
  if (!Array.isArray(input) || !input.length || input.length > items.length) return;
  const entries = [];
  const seen = new Set<number>();
  for (const entry of input) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).length !== 2
      || !Object.hasOwn(entry, 'index') || !Object.hasOwn(entry, 'strokes') || !Number.isSafeInteger(entry.index)
      || items[entry.index]?.type !== 'sticky' || seen.has(entry.index)) return;
    try { entries.push({ index: entry.index, strokes: normalizeStickySketch(entry.strokes) }); }
    catch (error) {
      if (error instanceof TypeError) return;
      throw error;
    }
    seen.add(entry.index);
  }
  return entries;
}

export function framePreviewDrawing({ objects: items = [], idRanks, textFormats, stickySketches }: SyncedFramePreview) {
  const ids = items.map((_, index) => {
    const suffix = idRanks ? String(idRanks[index]).padStart(3, '0') : String(index);
    return `linked-frame-item-${suffix}`;
  });
  const sketches = stickySketches && new Map(stickySketches.map(({ index, strokes }) => [index, strokes]));
  function endpointId(index: number | undefined) {
    if (index === undefined || !Number.isInteger(index) || index < 0 || index >= items.length) return undefined;
    const item = items[index];
    return item.type !== 'pen' && !isConnectionLine(item) ? ids[index] : undefined;
  }
  const objects = items.map(({ fromIndex, toIndex, ...item }, index): BoardObject => {
    const id = ids[index];
    if (!isConnectionLine(item)) {
      const stickySketch = sketches?.get(index);
      return { ...item, id, ...(stickySketch && { stickySketch }) };
    }
    return { ...item, id, fromId: endpointId(fromIndex), toId: endpointId(toIndex) };
  });
  return { objects, byId: new Map(objects.map(object => [object.id, object])),
    formats: textFormats ? new Map(textFormats.map(({ index, format }) => [ids[index], format])) : undefined };
}
