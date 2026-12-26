import { formerClipboard } from '../server/former-name.mjs';
import { useCallback, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { HandRoute, LinkedCellLink, Point, Role, SyncedCopyContent, SyncedCopySource, SyncedFrameItem, SyncedFramePreview } from './model';
import { isEditableRichTextLabelType, normalizeEditableLabelFormat, type BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { normalizeStickySketch } from '../server/sticky-sketch.mjs';
import { bendLimit, handRouteTurnLimit, lineTips } from '../server/drawing-looks.mjs';

import { syncedCopyLeaseDuration } from './synced-copy-lease';
import { previousSyncedFrameProjection, readSyncedFrameIdRanks, readSyncedFrameSketches, readSyncedFrameTableFormats, readSyncedTableCellFormats, type FrameProjectionVersion } from './synced-frame-preview';
import { t } from './i18n/text.ts';

const interval = 5_000;
const leaseDuration = 6_500;
const identifier = /^[a-z0-9][a-z0-9_.:-]{0,127}$/iu;
const projectionTag = /^"linked-[a-f0-9]{64}"$/u;
const textFormatsHeader = 'X-Canevif-Synced-Text-Formats';
const allowedTypes = new Set(['sticky', 'text', 'rect', 'ellipse', 'document', 'chart', 'code', 'table', 'frame']);
const appearanceFields = ['type', 'text', 'color', 'fill', 'stroke', 'textColor', 'shape', 'strokeWidth', 'opacity',
  'fontWeight', 'fontStyle', 'textAlign', 'fontSize'] as const;
const frameItemFields = new Set<string>([...appearanceFields, 'x', 'y', 'w', 'h']);
const styledFrameItemFields = new Set([...frameItemFields, 'linePattern']);
const penItemFields = new Set([...frameItemFields, 'points']);
const lineStyleFields = ['lineRoute', 'lineAnchors', 'linePattern', 'lineStartArrow', 'lineEndArrow'] as const;
const lineItemFields = new Set([...penItemFields, ...lineStyleFields, 'fromIndex', 'toIndex']);
const shapedLineItemFields = new Set([...lineItemFields, 'handRoute']);
const lookedLineItemFields = new Set([...shapedLineItemFields, 'startTip', 'endTip', 'dashGap', 'bend']);
const lineTypes = new Set(['line', 'arrow', 'connector']);
const lineRoutes = new Set(['straight', 'elbow', 'curve']);
const lineAnchors = new Set(['center', 'outline']);
const linePatterns = new Set(['solid', 'dashed', 'dotted']);
const lineArrows = new Set(['none', 'arrow']);
const knownTips: ReadonlySet<string> = new Set(lineTips);
const clipboardVersion = 'canevif-linked-copy/v1';
const emptyIds: ReadonlySet<string> = new Set();
const emptyContent: ReadonlyMap<string, SyncedCopyContent> = new Map();

type CopyMaterial = { source: SyncedCopySource; content: SyncedCopyContent; textFormat?: unknown };
type CopyRow = { id: string; material?: number } & Partial<CopyMaterial>;
type CopiesResponse = { copies: CopyRow[]; materials?: CopyMaterial[]; textFormatsOmitted?: true };
type Projection = {
  contents: ReadonlyMap<string, SyncedCopyContent>;
  sources: ReadonlyMap<string, SyncedCopySource>;
  etag?: string;
  richText: boolean;
  cellLinks: boolean;
  textFormatsOmitted: boolean;
  deadline: number;
  wallDeadline: number;
};
type Display = { scope: string; ids: ReadonlySet<string>; projection?: Projection };
type Poll = { read: () => void; clear: () => void; retire: (id: string) => void; source: (id: string) => SyncedCopySource | undefined;
  link: (id: string, content: SyncedCopyContent, link: LinkedCellLink) => string | undefined };

function copyAppearance(value: SyncedCopyContent | SyncedFrameItem) {
  const { text, color, fill, stroke, textColor, shape, strokeWidth, opacity, fontWeight, fontStyle, textAlign, fontSize } = value;
  if ([text, color, fill, stroke, textColor, shape, fontWeight, fontStyle, textAlign].some(field => field !== undefined && typeof field !== 'string')
    || [strokeWidth, opacity, fontSize].some(field => field !== undefined && !Number.isFinite(field))) return;
  return { text, color, fill, stroke, textColor, shape, strokeWidth, opacity, fontWeight, fontStyle, textAlign, fontSize };
}

function bounded(value: number, min: number, max: number) { return Number.isFinite(value) && value >= min && value <= max; }

function copyPoints(value: Point[]) {
  if (!Array.isArray(value) || value.length > 8192) return;
  const points: Point[] = [];
  for (const point of value) {
    if (!point || typeof point !== 'object' || Array.isArray(point) || Object.keys(point).length !== 2
      || !Object.hasOwn(point, 'x') || !Object.hasOwn(point, 'y') || !bounded(point.x, -1e8, 1e8) || !bounded(point.y, -1e8, 1e8)) return;
    points.push({ x: point.x, y: point.y });
  }
  return points;
}

function copyHandRoute(value: HandRoute): HandRoute | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { from, to, axis, turns, quarters, ...unknown } = value;
  if (Object.keys(unknown).length || [from, to].some(share => share !== undefined && !bounded(share, 0, 1))) return;
  const shares = { ...(from !== undefined && { from }), ...(to !== undefined && { to }) };
  if (!turns) return axis === undefined && turns === undefined && quarters === undefined ? shares : undefined;
  if (axis !== 'x' && axis !== 'y' || !Array.isArray(turns) || turns.length > handRouteTurnLimit
    || turns.some(turn => !Array.isArray(turn) || turn.length !== 2 || !bounded(turn[0], 0, 1) || !bounded(turn[1], -1e6, 1e6))
    || quarters !== undefined && (!Array.isArray(quarters) || quarters.length !== 2 || !quarters.every(turn => [0, 1, 2, 3].includes(turn)))) return;
  return { ...shares, axis, turns: turns.map(([share, offset]) => [share, offset]), ...(quarters && { quarters: [quarters[0], quarters[1]] }) };
}

/** Bouts, tirets espacés et courbure ; rien si l’un d’eux n’a pas une forme connue. */
function copyLineLook({ startTip, endTip, dashGap, bend }: SyncedFrameItem) {
  if ([startTip, endTip].some(tip => tip !== undefined && !knownTips.has(tip)) || dashGap !== undefined && dashGap !== 'wide') return;
  if (bend !== undefined && (!bend || typeof bend !== 'object' || Object.keys(bend).length !== 2
    || !bounded(bend.x, -bendLimit, bendLimit) || !bounded(bend.y, -bendLimit, bendLimit))) return;
  return { ...(startTip && { startTip }), ...(endTip && { endTip }), ...(dashGap && { dashGap }), ...(bend && { bend: { x: bend.x, y: bend.y } }) };
}

function copyFrameItem(item: SyncedFrameItem, frameVersion: FrameProjectionVersion): SyncedFrameItem | undefined {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return;
  const { type, x, y, w, h } = item;
  const line = lineTypes.has(type);
  const pen = type === 'pen';
  if (!allowedTypes.has(type) && (frameVersion === 1 || (!line && !pen))) return;
  const styledFrame = type === 'frame' && frameVersion >= 4;
  const fields = line ? frameVersion >= 11 ? lookedLineItemFields : frameVersion >= 10 ? shapedLineItemFields : lineItemFields : pen ? penItemFields : styledFrame ? styledFrameItemFields : frameItemFields;
  if (Object.keys(item).some(key => !fields.has(key)) || !bounded(x, -2e8, 2e8) || !bounded(y, -2e8, 2e8)
    || !bounded(w, 0, 1e6) || !bounded(h, 0, 1e6)) return;
  const appearance = copyAppearance(item);
  if (!appearance) return;
  const object = { ...appearance, type, x, y, w, h };
  if (styledFrame && item.linePattern !== undefined) {
    if (!linePatterns.has(item.linePattern)) return;
    return { ...object, linePattern: item.linePattern };
  }
  const points = item.points === undefined ? undefined : copyPoints(item.points);
  if (item.points !== undefined && !points) return;
  if (!line) return points ? { ...object, points } : object;

  const { lineRoute, lineAnchors: anchors, linePattern, lineStartArrow, lineEndArrow, fromIndex, toIndex } = item;
  if ((lineRoute !== undefined && !lineRoutes.has(lineRoute)) || (anchors !== undefined && !lineAnchors.has(anchors))
    || (linePattern !== undefined && !linePatterns.has(linePattern)) || (lineStartArrow !== undefined && !lineArrows.has(lineStartArrow))
    || (lineEndArrow !== undefined && !lineArrows.has(lineEndArrow))
    || [fromIndex, toIndex].some(index => index !== undefined && (!Number.isSafeInteger(index) || index < 0))) return;
  const handRoute = item.handRoute === undefined ? undefined : copyHandRoute(item.handRoute);
  const look = copyLineLook(item);
  if (item.handRoute !== undefined && !handRoute || !look) return;
  return { ...object, lineRoute, lineAnchors: anchors, linePattern, lineStartArrow, lineEndArrow, fromIndex, toIndex, points, ...look, ...(handRoute && { handRoute }) };
}

function readTextFormat(value: unknown, anchor: Pick<SyncedFrameItem, 'type' | 'text'>) {
  if (!isEditableRichTextLabelType(anchor.type, true)) throw new Error(t('Libellé de copie liée incompatible.'));
  const format = normalizeEditableLabelFormat(value, anchor.text ?? null, { lists: true, links: false, highlights: true });
  if (!format) throw new Error(t('Format de copie liée invalide.'));
  return format;
}

function readFrameTextFormats(value: SyncedFramePreview['textFormats'], nodes: SyncedFrameItem[]) {
  if (!Array.isArray(value) || !value.length || value.length > nodes.length) throw new Error(t('Formats de la zone liés invalides.'));
  const seen = new Set<number>();
  return value.map(entry => {
    if (!entry || Object.keys(entry).length !== 2 || !Object.hasOwn(entry, 'index') || !Object.hasOwn(entry, 'format')
      || !Number.isSafeInteger(entry.index) || !nodes[entry.index] || seen.has(entry.index)) {
      throw new Error(t('Libellé de la zone liée invalide.'));
    }
    seen.add(entry.index);
    return { index: entry.index, format: readTextFormat(entry.format, nodes[entry.index]) };
  });
}

function copyFramePreview(value: SyncedFramePreview, frameVersion: FrameProjectionVersion, richText: boolean): SyncedFramePreview | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(value, 'width') || !Object.hasOwn(value, 'height')) return;
  const { width, height, objects } = value;
  const hasObjects = Object.hasOwn(value, 'objects');
  const ranked = frameVersion >= 3;
  const hasTextFormats = Object.hasOwn(value, 'textFormats');
  const hasSketches = Object.hasOwn(value, 'stickySketches');
  const hasTableFormats = Object.hasOwn(value, 'tableTextFormats');
  if (hasTextFormats && (!richText || !hasObjects)) return;
  if (hasSketches && (frameVersion < 5 || !hasObjects)) return;
  if (hasTableFormats && (frameVersion < 6 || !richText || !hasObjects)) return;
  const fields = (hasObjects ? (ranked ? 4 : 3) : 2) + Number(hasTextFormats) + Number(hasSketches) + Number(hasTableFormats);
  if (Object.keys(value).length !== fields || !bounded(width, Number.MIN_VALUE, 1e6) || !bounded(height, Number.MIN_VALUE, 1e6)) return;
  if (!hasObjects) return { width, height };
  if (!Array.isArray(objects) || objects.length > 199) return;
  const idRanks = ranked ? readSyncedFrameIdRanks(value.idRanks, objects.length) : undefined;
  if (ranked && !idRanks) return;
  const nodes: SyncedFrameItem[] = [];
  for (const item of objects) {
    const node = copyFrameItem(item, frameVersion);
    if (!node) return;
    nodes.push(node);
  }
  function validTarget(index: number | undefined) {
    if (index === undefined) return true;
    const target = nodes[index];
    return !!target && target.type !== 'pen' && !lineTypes.has(target.type);
  }
  if (!nodes.every(node => validTarget(node.fromIndex) && validTarget(node.toIndex))) return;
  const textFormats = hasTextFormats ? readFrameTextFormats(value.textFormats, nodes) : undefined;
  const stickySketches = hasSketches ? readSyncedFrameSketches(value.stickySketches, nodes) : undefined;
  const tableTextFormats = hasTableFormats ? readSyncedFrameTableFormats(value.tableTextFormats, nodes, frameVersion >= 9) : undefined;
  return { width, height, objects: nodes, ...(idRanks && { idRanks }), ...(textFormats && { textFormats }),
    ...(stickySketches && { stickySketches }), ...(tableTextFormats && { tableTextFormats }) };
}

function copyContent(value: SyncedCopyContent, frameVersion: FrameProjectionVersion, richText: boolean): SyncedCopyContent | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !allowedTypes.has(value.type)) return;
  const appearance = copyAppearance(value);
  if (!appearance) return;
  const hasSketch = Object.hasOwn(value, 'stickySketch');
  if (hasSketch && (value.type !== 'sticky' || frameVersion < 8)) return;
  if (value.type !== 'frame') {
    const hasTableFormats = Object.hasOwn(value, 'tableTextFormats');
    if (hasTableFormats && (value.type !== 'table' || !richText || frameVersion < 7)) return;
    const tableTextFormats = hasTableFormats ? readSyncedTableCellFormats(value.tableTextFormats, appearance.text, frameVersion >= 9) : undefined;
    const stickySketch = hasSketch ? normalizeStickySketch(value.stickySketch) : undefined;
    const points = value.type === 'table' && value.points !== undefined ? copyPoints(value.points) : undefined;
    if (value.type === 'table' && value.points !== undefined && !points) return;
    return { ...appearance, type: value.type, ...(points && { points }), ...(tableTextFormats && { tableTextFormats }), ...(stickySketch && { stickySketch }) };
  }
  const linePattern = frameVersion >= 4 ? value.linePattern : undefined;
  if (linePattern !== undefined && !linePatterns.has(linePattern)) return;
  const framePreview = copyFramePreview(value.framePreview, frameVersion, richText);
  if (framePreview) return { ...appearance, type: 'frame', framePreview, ...(linePattern !== undefined && { linePattern }) };
}

function sameAppearance(first: SyncedCopyContent | SyncedFrameItem, second: SyncedCopyContent | SyncedFrameItem) {
  return appearanceFields.every(key => first[key] === second[key])
    && (first.type !== 'frame' || second.type !== 'frame' || first.linePattern === second.linePattern);
}

function samePoints(before: Point[] | undefined, after: Point[] | undefined) {
  return before === after || (!!before && !!after && before.length === after.length
    && before.every((point, index) => point.x === after[index].x && point.y === after[index].y));
}

function sameTextFormat(before?: BoardLabelTextFormat, after?: BoardLabelTextFormat) {
  return before === after || (!!before && !!after && JSON.stringify(before) === JSON.stringify(after));
}

function sameFramePreview(first: SyncedFramePreview, second: SyncedFramePreview) {
  if (first.width !== second.width || first.height !== second.height) return false;
  const ranks = first.idRanks;
  const nextRanks = second.idRanks;
  if (ranks !== nextRanks && (!ranks || !nextRanks || ranks.length !== nextRanks.length
    || ranks.some((rank, index) => rank !== nextRanks[index]))) return false;
  const formats = first.textFormats;
  const nextFormats = second.textFormats;
  if (formats !== nextFormats && (!formats || !nextFormats || formats.length !== nextFormats.length
    || formats.some(({ index, format }, slot) => index !== nextFormats[slot].index || !sameTextFormat(format, nextFormats[slot].format)))) return false;
  if (first.stickySketches !== second.stickySketches
    && JSON.stringify(first.stickySketches) !== JSON.stringify(second.stickySketches)) return false;
  if (first.tableTextFormats !== second.tableTextFormats
    && JSON.stringify(first.tableTextFormats) !== JSON.stringify(second.tableTextFormats)) return false;
  const before = first.objects;
  const after = second.objects;
  if (before === after) return true;
  return !!before && !!after && before.length === after.length && before.every((item, index) => {
    const next = after[index];
    return item.x === next.x && item.y === next.y && item.w === next.w && item.h === next.h && sameAppearance(item, next)
      && item.fromIndex === next.fromIndex && item.toIndex === next.toIndex
      && lineStyleFields.every(key => item[key] === next[key]) && ['handRoute', 'startTip', 'endTip', 'dashGap', 'bend'].every(key => JSON.stringify(item[key as keyof SyncedFrameItem]) === JSON.stringify(next[key as keyof SyncedFrameItem]))
      && samePoints(item.points, next.points);
  });
}

function readMaterial(row: Partial<CopyMaterial>, frameVersion: FrameProjectionVersion, richText: boolean): CopyMaterial | undefined {
  const { source, content } = row;
  if (!source || typeof source.boardId !== 'string' || typeof source.objectId !== 'string'
    || !identifier.test(source.boardId) || !identifier.test(source.objectId) || !content) return;
  const safeContent = copyContent(content, frameVersion, richText);
  if (!safeContent) return;
  if (richText && Object.hasOwn(row, 'textFormat')) {
    if (safeContent.type === 'frame') return;
    safeContent.textFormat = readTextFormat(row.textFormat, safeContent);
  }
  return { source: { boardId: source.boardId, objectId: source.objectId }, content: safeContent };
}

function readCompactMaterials(rows: CopyMaterial[] | undefined, frameVersion: FrameProjectionVersion, richText: boolean) {
  if (!Array.isArray(rows) || rows.length > 200) throw new Error(t('Sources des copies liées indisponibles.'));
  const seen = new Set<string>();
  return rows.map(row => {
    if (!row || Object.keys(row).length !== 2 + Number(richText && Object.hasOwn(row, 'textFormat'))
      || !Object.hasOwn(row, 'source') || !Object.hasOwn(row, 'content')
      || !row.source || Object.keys(row.source).length !== 2) throw new Error(t('Source de copie liée invalide.'));
    const material = readMaterial(row, frameVersion, richText);
    if (!material) throw new Error(t('Source de copie liée invalide.'));
    const key = `${material.source.boardId}/${material.source.objectId}`;
    if (seen.has(key)) throw new Error(t('Source de copie liée dupliquée.'));
    seen.add(key);
    return material;
  });
}

function readCopies(payload: CopiesResponse, previousIds: ReadonlySet<string>, previous: Projection | undefined,
  allow: (id: string) => boolean, frameVersion: FrameProjectionVersion, richText: boolean) {
  if (!payload || typeof payload !== 'object') throw new Error(t('Copies liées indisponibles.'));
  const rows = payload.copies;
  if (!Array.isArray(rows) || rows.length > 200) throw new Error(t('Copies liées indisponibles.'));
  const materials = Object.hasOwn(payload, 'materials') ? readCompactMaterials(payload.materials, frameVersion, richText) : undefined;
  const referenced = new Set<number>();
  const ids = new Set<string>();
  const seen = new Set<string>();
  const contents = new Map<string, SyncedCopyContent>();
  const sources = new Map<string, SyncedCopySource>();
  const comparedFrames = new Map<SyncedCopyContent, { before: SyncedCopyContent; result: SyncedCopyContent }>();
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || !identifier.test(row.id) || seen.has(row.id)) throw new Error(t('Copie liée invalide.'));
    seen.add(row.id);
    const hasReference = Object.hasOwn(row, 'material');
    let material: CopyMaterial | undefined;
    if (materials) {
      if (Object.keys(row).length !== (hasReference ? 2 : 1)) throw new Error(t('Copie liée invalide.'));
      if (hasReference) {
        const index = row.material;
        if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 || index >= materials.length) {
          throw new Error(t('Référence de copie liée invalide.'));
        }
        referenced.add(index);
        material = materials[index];
      }
    } else if (hasReference) throw new Error(t('Référence de copie liée invalide.'));
    if (!allow(row.id)) continue;
    ids.add(row.id);
    if (!materials) material = readMaterial(row, frameVersion, false);
    if (!material) continue;
    const { content, source } = material;
    const existing = previous?.contents.get(row.id);
    let result = content;
    if (existing && existing.type === 'frame' && content.type === 'frame') {
      const compared = comparedFrames.get(content);
      if (compared?.before === existing) result = compared.result;
      else {
        if (sameFramePreview(existing.framePreview, content.framePreview)) {
          result = sameAppearance(existing, content) ? existing : { ...content, framePreview: existing.framePreview };
        }
        comparedFrames.set(content, { before: existing, result });
      }
    } else if (existing && existing.type !== 'frame' && content.type !== 'frame'
      && sameAppearance(existing, content) && samePoints(existing.points, content.points) && sameTextFormat(existing.textFormat, content.textFormat)
      && (existing.stickySketch === content.stickySketch || JSON.stringify(existing.stickySketch) === JSON.stringify(content.stickySketch))
      && (existing.tableTextFormats === content.tableTextFormats
        || JSON.stringify(existing.tableTextFormats) === JSON.stringify(content.tableTextFormats))) result = existing;
    contents.set(row.id, result);
    sources.set(row.id, source);
  }
  if (materials && referenced.size !== materials.length) throw new Error(t('Source de copie liée sans référence.'));
  const unchangedIds = previousIds.size === ids.size && [...ids].every(id => previousIds.has(id));
  const unchangedContents = previous && previous.contents.size === contents.size
    && [...contents].every(([id, content]) => previous.contents.get(id) === content);
  return {
    ids: unchangedIds ? previousIds : ids,
    contents: unchangedContents ? previous.contents : contents.size ? contents : emptyContent,
    sources, complete: ids.size === seen.size, textFormatsOmitted: richText && Boolean(materials) && payload.textFormatsOmitted === true,
  };
}

function visible() { return navigator.onLine && document.visibilityState === 'visible'; }

function fresh(projection: Projection | undefined): projection is Projection {
  return !!projection && performance.now() < projection.deadline && Date.now() < projection.wallDeadline;
}

function privateValidator(response: Response) {
  const tag = response.headers.get('ETag');
  const noStore = response.headers.get('Cache-Control')?.split(',').some(value => value.trim().toLowerCase() === 'no-store');
  return noStore && tag && projectionTag.test(tag) ? tag : undefined;
}

export function useSyncedBoardCopies(boardId: string, accountId: string, role: Role, enabled: boolean, allow: (id: string) => boolean) {
  const [display, setDisplay] = useState<Display>();
  const lifecycle = useRef<Poll | null>(null);
  const negotiation = useRef<{ scope: string; frameVersion: FrameProjectionVersion } | undefined>(undefined);
  const scope = `${boardId}:${accountId}:${role}`;

  useLayoutEffect(() => {
    setDisplay(undefined);
    const previousNegotiation = negotiation.current;
    const selectedFormat = previousNegotiation?.scope === scope ? previousNegotiation : { scope, frameVersion: 11 as const };
    negotiation.current = selectedFormat;
    if (!enabled) return;
    let open = true;
    let pageActive = true;
    let request: AbortController | undefined;
    let retiredDuringRead: Set<string> | undefined;
    let pollTimer: number | undefined;
    let leaseTimer: number | undefined;
    let ids = emptyIds;
    let projection: Projection | undefined;
    const active = () => open && pageActive && visible();

    function flush(dropIds = false) {
      window.clearTimeout(leaseTimer);
      if (dropIds) ids = emptyIds;
      projection = undefined;
      if (open) setDisplay({ scope, ids });
    }

    function suspend(dropIds = false) {
      window.clearTimeout(pollTimer);
      request?.abort();
      request = undefined;
      retiredDuringRead = undefined;
      flush(dropIds);
    }

    function publish(next: Projection) {
      projection = next;
      setDisplay({ scope, ids, projection: next });
      window.clearTimeout(leaseTimer);
      leaseTimer = window.setTimeout(() => flush(), Math.max(1, Math.ceil(next.deadline - performance.now())));
    }

    function retire(id: string) {
      retiredDuringRead?.add(id);
      if (!ids.has(id)) return;
      const nextIds = new Set(ids);
      nextIds.delete(id);
      ids = nextIds;
      if (!fresh(projection)) {
        flush();
        return;
      }
      const contents = new Map(projection.contents);
      const sources = new Map(projection.sources);
      contents.delete(id);
      sources.delete(id);
      publish({ ...projection, contents, sources, etag: undefined, textFormatsOmitted: contents.size > 0 && projection.textFormatsOmitted });
    }

    function read() {
      if (!active() || request) return;
      window.clearTimeout(pollTimer);
      const controller = new AbortController();
      request = controller;
      const retired = new Set<string>();
      retiredDuringRead = retired;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(4_000)]);
      const started = performance.now();
      const wallStarted = Date.now();
      const tag = fresh(projection) ? projection.etag : undefined;
      const previousDeadline = projection?.deadline;
      const frameVersion = selectedFormat.frameVersion;
      let retryUnconditionally = false;
      void (async () => {
        try {
          const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/synced-copies`, {
            cache: 'no-store', credentials: 'same-origin',
            headers: { 'X-Canevif-Account': accountId, 'X-Canevif-Projection': 'compact', 'X-Canevif-Frame-Projection': String(frameVersion),
              [textFormatsHeader]: '1', 'X-Canevif-Text-Highlights': '1', ...(tag && { 'If-None-Match': tag }) }, signal,
          });
          signal.throwIfAborted();
          if (!active() || request !== controller) return;
          const budget = syncedCopyLeaseDuration(response.headers, leaseDuration);
          const deadline = started + budget;
          const wallDeadline = wallStarted + budget;
          if ((response.ok || response.status === 304) && (performance.now() >= deadline || Date.now() >= wallDeadline)) {
            flush(true);
            await response.body?.cancel().catch(() => {});
            return;
          }
          const validatedTag = privateValidator(response);
          const richText = response.headers.get(textFormatsHeader) === '1';
          if (response.status === 304) {
            if (tag && validatedTag === tag && fresh(projection) && projection.etag === tag && projection.deadline === previousDeadline
              && projection.richText === richText && performance.now() < deadline && Date.now() < wallDeadline) {
              publish({ ...projection, deadline, wallDeadline });
            } else {
              flush();
              retryUnconditionally = Boolean(tag);
            }
            return;
          }
          if (!response.ok) {
            const older = previousSyncedFrameProjection(response.status, frameVersion);
            if (older !== undefined) {
              selectedFormat.frameVersion = older;
              retryUnconditionally = true;
            }
            flush([401, 403, 404].includes(response.status));
            await response.body?.cancel().catch(() => {});
            return;
          }
          const payload = await response.json() as CopiesResponse;
          signal.throwIfAborted();
          if (!active() || request !== controller || performance.now() >= deadline || Date.now() >= wallDeadline) return;
          const next = readCopies(payload, ids, projection, id => !retired.has(id) && allow(id), frameVersion, richText);
          ids = next.ids;
          publish({ contents: next.contents, sources: next.sources, etag: next.complete ? validatedTag : undefined,
            richText, cellLinks: richText && frameVersion >= 9, textFormatsOmitted: next.textFormatsOmitted, deadline, wallDeadline });
        } catch {
          if (active() && request === controller) flush();
        } finally {
          if (request === controller) {
            request = undefined;
            retiredDuringRead = undefined;
            if (active()) pollTimer = window.setTimeout(read, retryUnconditionally ? 0 : Math.max(0, interval - (performance.now() - started)));
          }
        }
      })();
    }

    function onVisibility() { if (active()) read(); else suspend(); }
    function onOffline() { suspend(); }
    function onPageHide() { pageActive = false; suspend(); }
    function onPageShow() { pageActive = true; onVisibility(); }

    lifecycle.current = {
      read,
      clear: () => suspend(true),
      retire,
      source: id => active() && fresh(projection) ? projection?.sources.get(id) : undefined,
      link: (id, content, link) => {
        if (!active() || !allow(id) || !fresh(projection) || !projection.cellLinks || !projection.etag || projection.contents.get(id) !== content) return;
        const query = new URLSearchParams({ view: 'cell-link', account: accountId, witness: projection.etag, row: String(link.row),
          column: String(link.column), start: String(link.start), end: String(link.end), ...(link.frame !== undefined && { frame: String(link.frame) }) });
        return `/api/boards/${encodeURIComponent(boardId)}/synced-copies/${encodeURIComponent(id)}?${query}`;
      },
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    read();
    return () => {
      open = false;
      suspend(true);
      lifecycle.current = null;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [accountId, allow, boardId, enabled, scope]);

  const refresh = useCallback(() => lifecycle.current?.read(), []);
  const clear = useCallback(() => lifecycle.current?.clear(), []);
  const retire = useCallback((id: string) => lifecycle.current?.retire(id), []);
  const getSource = useCallback((id: string) => lifecycle.current?.source(id), []);
  const cellLinkDestination = useCallback((id: string, content: SyncedCopyContent, link: LinkedCellLink) => lifecycle.current?.link(id, content, link), []);
  const current = enabled && display?.scope === scope ? display : undefined;
  const projection = current?.projection;
  const live = projection && visible() && fresh(projection) ? projection : undefined;
  return { linkedCopyIds: current?.ids ?? emptyIds, syncedCopies: live?.contents ?? emptyContent,
    sources: live?.sources, projectionDeadline: live?.deadline, projectionWallDeadline: live?.wallDeadline,
    textFormatsOmitted: live?.textFormatsOmitted ?? false, cellLinkWitness: live?.cellLinks ? live.etag : undefined,
    cellLinkDestination, getSource, refresh, clear, retire };
}

export type SyncedCopyAttempt = Point & { id: string; sourceBoardId: string; sourceObjectId: string };
type Props = {
  initialLink?: string;
  getCenter: () => Point;
  insert: (attempt: SyncedCopyAttempt, signal: AbortSignal) => Promise<{ copyId: string; revision: number }>;
  close: () => void;
  done: () => void;
};

function parseObjectLink(raw: string): SyncedCopySource | null {
  try {
    const url = new URL(raw.trim(), window.location.href);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== window.location.origin || url.username || url.password
      || (url.pathname !== '/' && url.pathname !== window.location.pathname)) return null;
    const fragment = new URLSearchParams(url.hash.slice(1));
    const boardId = url.searchParams.get('board');
    const objectId = fragment.get('object');
    if (url.searchParams.size !== 1 || fragment.size !== 1 || !boardId || !objectId || !identifier.test(boardId) || !identifier.test(objectId)) return null;
    return { boardId, objectId };
  } catch { return null; }
}

export function supportsSyncedCopy(type: string) { return allowedTypes.has(type); }

export function syncedCopyClipboardText(link: URL) { return `${clipboardVersion}\n${link.href}`; }

export function syncedCopyLinkFromClipboard(text: string): string | undefined {
  if (![clipboardVersion, formerClipboard.link].some(known => text.startsWith(known.slice(0, known.indexOf('/') + 1)))) return;
  if (text.length > 1024) throw new Error(t('La référence de copie liée est invalide.'));
  const lines = text.split(/\r?\n/u);
  const [version, link] = lines;
  if (lines.length !== 2 || (version !== clipboardVersion && version !== formerClipboard.link) || !/^https?:\/\//u.test(link) || !parseObjectLink(link)) {
    throw new Error(t('Cette référence de copie liée n’est pas valide pour ce site Canevif.'));
  }
  return link;
}

function limitPoint(value: number) { return Math.max(-1e8, Math.min(1e8, value)); }

export function SyncedCopyForm({ initialLink, getCenter, insert, close, done }: Props) {
  const [link, setLink] = useState(initialLink ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef<SyncedCopyAttempt | undefined>(undefined);
  const active = useRef<AbortController | undefined>(undefined);
  useLayoutEffect(() => () => active.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current) return;
    const source = parseObjectLink(link);
    if (!source) { setError(t('Collez le lien d’un objet depuis ce site Canevif.')); return; }
    const center = getCenter();
    const previous = attempt.current;
    const input = previous?.sourceBoardId === source.boardId && previous.sourceObjectId === source.objectId ? previous : {
      id: crypto.randomUUID(), sourceBoardId: source.boardId, sourceObjectId: source.objectId,
      x: limitPoint(center.x - 90), y: limitPoint(center.y - 55),
    };
    attempt.current = input;
    const controller = new AbortController();
    active.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    setBusy(true);
    setError('');
    try {
      const receipt = await insert(input, signal);
      signal.throwIfAborted();
      if (receipt.copyId !== input.id || !Number.isSafeInteger(receipt.revision) || receipt.revision < 1) throw new Error(t('La confirmation est indisponible. Réessayez avec le même lien.'));
      done();
    } catch (failure) {
      if (controller.signal.aborted) return;
      const timedOut = signal.aborted || (failure instanceof Error && failure.name === 'TimeoutError');
      setError(timedOut ? t('La confirmation a expiré. Réessayez avec le même lien.')
        : failure instanceof Error && !(failure instanceof TypeError) ? failure.message : t('L’insertion est indisponible. Réessayez avec le même lien.'));
    } finally {
      active.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <form className="stack-form" aria-busy={busy} onSubmit={event => void submit(event)}>
    <p className="dialog-subtitle">{initialLink ? t('Confirmez l’insertion de la copie liée dans ce tableau.') : t('Collez le lien d’un objet.')}{' '}{t('Son contenu reste visible uniquement pour les personnes qui ont accès à l’original et peuvent le copier.')}</p>
    <label>{t('Lien vers l’objet')}<input autoFocus value={link} maxLength={1024} required disabled={busy} autoComplete="off" spellCheck={false}
      onChange={event => { setLink(event.target.value); setError(''); }}/></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" onClick={close}>{t('Annuler')}</button>
      <button type="submit" className="button button-primary" disabled={busy || !link.trim()}>{busy ? t('Insertion…') : t('Insérer la copie')}</button>
    </div>
  </form>;
}
