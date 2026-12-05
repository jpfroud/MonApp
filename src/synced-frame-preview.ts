import { isConnectionLine } from './connection-line.ts';
import type { BoardObject, SyncedFramePreview } from './model.ts';

export type FrameProjectionVersion = 1 | 2 | 3 | 4;

export function previousSyncedFrameProjection(status: number, version: FrameProjectionVersion): FrameProjectionVersion | undefined {
  if (status !== 400) return;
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

export function framePreviewDrawing({ objects: items = [], idRanks, textFormats }: SyncedFramePreview) {
  const ids = items.map((_, index) => {
    const suffix = idRanks ? String(idRanks[index]).padStart(3, '0') : String(index);
    return `linked-frame-item-${suffix}`;
  });
  function endpointId(index: number | undefined) {
    if (index === undefined || !Number.isInteger(index) || index < 0 || index >= items.length) return undefined;
    const item = items[index];
    return item.type !== 'pen' && !isConnectionLine(item) ? ids[index] : undefined;
  }
  const objects = items.map(({ fromIndex, toIndex, ...item }, index): BoardObject => {
    const id = ids[index];
    if (!isConnectionLine(item)) return { ...item, id };
    return { ...item, id, fromId: endpointId(fromIndex), toId: endpointId(toIndex) };
  });
  return { objects, byId: new Map(objects.map(object => [object.id, object])),
    formats: textFormats ? new Map(textFormats.map(({ index, format }) => [ids[index], format])) : undefined };
}
