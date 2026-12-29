import { isTableExtra } from '../server/table-extras.mjs';
import { pointWords } from './table-cells/table-words.ts';
import type { Point } from './model';
import { isConnectionLine } from './connection-line.ts';
import { boardRichTextLimits, normalizeEditableLabelFormat, readBoardRichTextLinks } from '../server/board-rich-text.mjs';
import { normalizeStickySketch } from '../server/sticky-sketch.mjs';
import { parseTableText } from '../server/table-text.mjs';
import type { BoardObject, LinkedCellLink, SyncedCopyContent, SyncedFrameCellTextFormat, SyncedFrameItem, SyncedFramePreview } from './model.ts';
import { t } from './i18n/text.ts';

export type FrameProjectionVersion = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export function previousSyncedFrameProjection(status: number, version: FrameProjectionVersion): FrameProjectionVersion | undefined {
  if (status !== 400) return;
  if (version === 11) return 10;
  if (version === 10) return 9;
  if (version === 9) return 8;
  if (version === 8) return 7;
  if (version === 7) return 6;
  if (version === 6) return 5;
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

const invalidTableFormats = () => new Error(t('Formats de cellules de la copie liée invalides.'));

export function readSyncedTableCellFormats(input: readonly SyncedFrameCellTextFormat[] | undefined, tableText: string | undefined, links = false) {
  if (!Array.isArray(input) || !input.length || input.length > boardRichTextLimits.cells) throw invalidTableFormats();
  const rows = parseTableText(tableText);
  const addresses = new Set<string>();
  return input.map((cell: SyncedFrameCellTextFormat) => {
    if (!cell || Object.keys(cell).length !== 3 || !Object.hasOwn(cell, 'row') || !Object.hasOwn(cell, 'column')
      || !Object.hasOwn(cell, 'format') || !Number.isSafeInteger(cell.row) || !Number.isSafeInteger(cell.column) || cell.row < 1) {
      throw invalidTableFormats();
    }
    const text = rows[cell.row]?.[cell.column];
    const address = `${cell.row}:${cell.column}`;
    if (text === undefined || addresses.has(address)) throw invalidTableFormats();
    addresses.add(address);
    const format = normalizeEditableLabelFormat(cell.format, text, { lists: true, links });
    if (!format) throw invalidTableFormats();
    return { row: cell.row, column: cell.column, format };
  });
}

export function syncedCellFormatMap(cells: readonly SyncedFrameCellTextFormat[]) {
  return new Map(cells.map(({ row, column, format }) => [`${row}:${column}`, format]));
}

export function linkedCellLinks(content: SyncedCopyContent): LinkedCellLink[] {
  if (content.opacity === 0) return [];
  function links(text: string | undefined, kept: readonly SyncedFrameCellTextFormat[] = [], points?: readonly Point[], frame?: number) {
    if (!kept.length && !points?.some(isTableExtra)) return [];
    const rows = parseTableText(text), own = [...pointWords(rows, points)].map(([place, format]) => { const [row, column] = place.split(':').map(Number); return { row, column, format }; });
    const formats = [...kept, ...own.filter(cell => !kept.some(({ row, column }) => row === cell.row && column === cell.column))];
    return formats.flatMap(({ row, column, format }) => {
      const value = rows[row]?.[column];
      return typeof value === 'string' ? readBoardRichTextLinks(value, format).map(link => ({ ...link, row, column,
        ...(frame !== undefined && { frame }) })) : [];
    });
  }
  if (content.type === 'table') return links(content.text, content.tableTextFormats, content.points);
  if (content.type !== 'frame') return [];
  const { framePreview } = content;
  return framePreview.objects?.flatMap((item, index) => item.type === 'table' && item.opacity !== 0
    ? links(item.text, framePreview.tableTextFormats?.find(entry => entry.index === index)?.cells, item.points, index) : []) ?? [];
}

export function readSyncedFrameTableFormats(input: SyncedFramePreview['tableTextFormats'], items: readonly SyncedFrameItem[], links = false) {
  if (!Array.isArray(input) || !input.length || input.length > items.length) throw invalidTableFormats();
  const tables = new Set<number>();
  return input.map(entry => {
    if (!entry || Object.keys(entry).length !== 2 || !Object.hasOwn(entry, 'index') || !Object.hasOwn(entry, 'cells')
      || !Number.isSafeInteger(entry.index) || items[entry.index]?.type !== 'table' || tables.has(entry.index)) throw invalidTableFormats();
    tables.add(entry.index);
    return { index: entry.index, cells: readSyncedTableCellFormats(entry.cells, items[entry.index].text, links) };
  });
}

export function framePreviewDrawing({ objects: items = [], idRanks, textFormats, stickySketches, tableTextFormats }: SyncedFramePreview) {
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
    formats: textFormats ? new Map(textFormats.map(({ index, format }) => [ids[index], format])) : undefined,
    tableFormats: tableTextFormats && new Map(tableTextFormats.map(({ index, cells }) =>
      [ids[index], syncedCellFormatMap(cells)])) };
}
