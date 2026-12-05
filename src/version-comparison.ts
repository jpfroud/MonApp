import type { BoardObject } from './model';
import { decodeBoardChart } from '../server/board-chart.mjs';
import { decodeBoardDocument } from '../server/board-document.mjs';
import { isEditableRichTextLabelType, type BoardCellTextFormat, type BoardLabelTextFormat } from '../server/board-rich-text.mjs';

export const versionChangesPageSize = 20;
export type VersionChange = { id: string; before?: string; after?: string; expectedNoteText?: string | null;
  expectedNoteFormat?: BoardLabelTextFormat | null; noteFormatChanged?: boolean; cellFormatChanged?: boolean };
type TextFormats = ReadonlyMap<string, BoardLabelTextFormat>;
type CellFormats = ReadonlyMap<string, BoardCellTextFormat>;
export type VersionChanges = { added: VersionChange[]; modified: VersionChange[]; removed: VersionChange[] };

function equalJson(first: unknown, second: unknown): boolean {
  if (first === second) return true;
  if (Array.isArray(first) || Array.isArray(second)) {
    return Array.isArray(first) && Array.isArray(second) && first.length === second.length
      && first.every((value, index) => equalJson(value, second[index]));
  }
  if (!first || !second || typeof first !== 'object' || typeof second !== 'object') return false;
  return equalFields(first as Record<string, unknown>, second as Record<string, unknown>);
}

function equalFields<T extends object>(first: T, second: T, skip?: (key: string) => boolean) {
  function entriesMatch(source: T, target: T) {
    return Object.entries(source).every(([key, value]) => value === undefined || skip?.(key)
      || (Object.hasOwn(target, key) && equalJson(value, target[key as keyof T])));
  }
  return entriesMatch(first, second) && Object.entries(second).every(([key, value]) => value === undefined || skip?.(key)
    || (Object.hasOwn(first, key) && first[key as keyof T] !== undefined));
}

function sameObject(before: BoardObject, after: BoardObject) {
  if (before.type !== after.type) return false;
  // Version previews carry neither current card assignments nor playable video attachments.
  return equalFields(before, after, key => key === 'cardAssigneeId' || (key === 'attachmentId' && before.type === 'video'));
}

function label(object: BoardObject, describe: (object: BoardObject) => string) {
  const title = object.type === 'document' ? decodeBoardDocument(object.text)?.title
    : object.type === 'chart' ? decodeBoardChart(object.text)?.title
    : object.type === 'image' ? object.imageAlt
    : object.type === 'table' ? undefined : object.text;
  const text = title?.trim() ? title : describe(object);
  const excerpt = /^.{0,96}/su.exec(text)![0];
  return excerpt.length < text.length ? `${excerpt}…` : excerpt;
}

export function compareVersionObjects(saved: readonly BoardObject[], confirmed: ReadonlyMap<string, BoardObject>,
  describe: (object: BoardObject) => string, formats?: { saved: TextFormats; current: TextFormats; shapeLabels?: boolean },
  cellFormats?: { saved: CellFormats; current: CellFormats }): VersionChanges {
  const changes: VersionChanges = { added: [], modified: [], removed: [] };
  const savedIds = new Set<string>();
  for (const before of saved) {
    savedIds.add(before.id);
    const after = confirmed.get(before.id);
    if (!after) changes.removed.push({ id: before.id, before: label(before, describe) });
    else {
      const currentFormat = formats?.current.get(after.id) ?? null;
      const noteFormatChanged = Boolean(formats && before.type === after.type && isEditableRichTextLabelType(after.type, formats.shapeLabels)
        && !equalJson(formats.saved.get(before.id) ?? null, currentFormat));
      const cellFormatChanged = Boolean(cellFormats && before.type === 'table' && after.type === 'table'
        && !equalJson(cellFormats.saved.get(before.id) ?? null, cellFormats.current.get(after.id) ?? null));
      if (!noteFormatChanged && !cellFormatChanged && sameObject(before, after)) continue;
      const canRestore = before.type === 'sticky' && after.type === 'sticky' && !after.locked
        && (noteFormatChanged || (before.text ?? '') !== (after.text ?? ''));
      changes.modified.push({ id: before.id, before: label(before, describe), after: label(after, describe),
        ...(noteFormatChanged && { noteFormatChanged }),
        ...(cellFormatChanged && { cellFormatChanged }),
        ...(canRestore && { expectedNoteText: after.text ?? null, ...(formats && { expectedNoteFormat: currentFormat }) }) });
    }
  }
  for (const after of confirmed.values()) {
    if (!savedIds.has(after.id)) changes.added.push({ id: after.id, after: label(after, describe) });
  }
  return changes;
}
