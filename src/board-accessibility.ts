import { boardBackgrounds, type BoardBackground } from './board-background.ts';
import { isBpmnShape } from './bpmn-shape.ts';
import { objectBodyFill, orderObjects, renderedLabelColor, textStyle } from './canvas-object-style.ts';
import { connectionLineBounds, isConnectionLine } from './connection-line.ts';
import type { GridStyle } from './grid-settings';
import type { BoardObject } from './model';
import { shapeTextAreas } from './shape-geometry.ts';
import { stickyTagBadge } from './sticky-tag-badge.ts';

export type BoardAccessibilityKind = 'image-alt' | 'frame-title' | 'text-contrast';
export interface BoardAccessibilityFinding {
  kind: BoardAccessibilityKind;
  objectId: string;
  label: string;
  ratio?: number;
  threshold?: number;
}
export interface BoardAccessibilityReport {
  findings: BoardAccessibilityFinding[];
  objects: number;
  measuredText: number;
  unmeasuredText: number;
}

type Box = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type Paint = { order: number; box: Box };
type Bucket = { entries: Paint[]; overflow: boolean };
type Occlusion = (target: Box, order: number, opaqueFill: boolean) => boolean;

const maximumIndexedObjects = 10_000;
const cellSize = 512;
const maximumCellsPerObject = 12;
const maximumCandidates = 96;
const maximumPenPoints = 80_000;
const penPointLimit = 1e8;
const solidHex = /^#(?:[\da-f]{3}|[\da-f]{6})$/iu;
const hasTextInk = /[^\s\p{Default_Ignorable_Code_Point}]/u;

function visibleText(value: string | undefined): value is string {
  return typeof value === 'string' && hasTextInk.test(value);
}

function textLabel(text: string) {
  const firstLine = text.split('\n').find(visibleText)?.trim() ?? 'Texte';
  const snippet = firstLine.slice(0, 80).replace(/[\uD800-\uDBFF]$/u, '');
  return firstLine.length > 80 ? `${snippet}…` : snippet;
}

function luminance(hex: string) {
  if (!solidHex.test(hex)) return;
  const canonical = hex.length === 4 ? hex.replace(/([\da-f])/giu, '$1$1') : hex;
  const component = (offset: number) => {
    const value = Number.parseInt(canonical.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * component(1) + 0.7152 * component(3) + 0.0722 * component(5);
}

function contrast(foreground: string, background: string) {
  const a = luminance(foreground), b = luminance(background);
  return a === undefined || b === undefined ? undefined : (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function intersects(a: Box, b: Box) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function inset(box: Box, amount: number): Box {
  return { x: box.x + amount, y: box.y + amount, w: box.w - 2 * amount, h: box.h - 2 * amount };
}

function cellKeys(box: Box) {
  const left = Math.floor(box.x / cellSize), right = Math.floor((box.x + box.w) / cellSize);
  const top = Math.floor(box.y / cellSize), bottom = Math.floor((box.y + box.h) / cellSize);
  if ((right - left + 1) * (bottom - top + 1) > maximumCellsPerObject) return;
  const keys: string[] = [];
  for (let x = left; x <= right; x++) {
    for (let y = top; y <= bottom; y++) keys.push(`${x}:${y}`);
  }
  return keys;
}

// Linked content has its own access lease. Inspect only the canonical board, and
// treat each neutral placeholder as potentially painting a projected frame title.
function linkedPlaceholder(object: BoardObject) {
  return object.type === 'rect' && object.text === 'Copie liée' && object.fill === '#e6e2f2' && object.stroke === '#7157a6';
}

function penBounds(object: BoardObject, checkPoints: boolean): Box {
  if (!checkPoints) return { x: object.x - penPointLimit, y: object.y - penPointLimit, w: penPointLimit * 2, h: penPointLimit * 2 };
  const points = object.points ?? [];
  if (!points.length) return object;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const { x, y } of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { x: object.x + left, y: object.y + top, w: right - left, h: bottom - top };
}

function paintBounds(object: BoardObject, byId: ReadonlyMap<string, BoardObject>, checkPoints: boolean): Box {
  if (isConnectionLine(object)) return inset(connectionLineBounds(object, byId), -2);
  if (object.type === 'pen') return inset(penBounds(object, checkPoints), -(object.strokeWidth ?? 2.5) / 2 - 1);
  const titleHeight = object.type === 'frame' && visibleText(object.text) ? textStyle(object).fontSize + 8
    : linkedPlaceholder(object) ? 1_000_008 : 0;
  // The nominal paint envelope includes the object's stroke and any note/card shadow.
  const margin = object.type === 'sticky' || object.type === 'card' ? 32 : 17;
  return inset({ x: object.x, y: object.y - titleHeight, w: object.w, h: object.h + titleHeight }, -margin);
}

function overlapIndex(ordered: BoardObject[]): Occlusion {
  if (ordered.length > maximumIndexedObjects) return () => true;
  const byId = new Map(ordered.map(object => [object.id, object]));
  const checkPoints = ordered.reduce((sum, object) => sum + (object.type === 'pen' ? object.points?.length ?? 0 : 0), 0) <= maximumPenPoints;
  const cells = new Map<string, Bucket>();
  const large: Paint[] = [];
  for (const [order, object] of ordered.entries()) {
    if (object.opacity === 0) continue;
    const box = paintBounds(object, byId, checkPoints);
    const entry = { box, order };
    const keys = cellKeys(box);
    if (!keys) {
      if (large.length === maximumCandidates) return () => true;
      large.push(entry);
      continue;
    }
    for (const key of keys) {
      let bucket = cells.get(key);
      if (!bucket) {
        bucket = { entries: [], overflow: false };
        cells.set(key, bucket);
      }
      if (bucket.entries.length < maximumCandidates) bucket.entries.push(entry);
      else bucket.overflow = true;
    }
  }

  return (target, order, opaqueFill) => {
    const keys = cellKeys(target);
    if (!keys) return true;
    const conflicting = (entry: Paint) => entry.order !== order
      && (!opaqueFill || entry.order > order) && intersects(entry.box, target);
    if (large.some(conflicting)) return true;
    return keys.some(key => {
      const bucket = cells.get(key);
      return bucket?.overflow || bucket?.entries.some(conflicting);
    });
  };
}

function opaqueLabelBox(object: BoardObject, padding: number): Box | undefined {
  if (object.type !== 'sticky' && object.type !== 'rect' && object.type !== 'ellipse' && object.type !== 'card') return;
  if (linkedPlaceholder(object) || object.cardMirrorOf) return;
  const shape = object.type === 'rect' || object.type === 'ellipse' ? object.shape : undefined;
  if (isBpmnShape(shape)) return;
  const area = shape && shapeTextAreas[shape];
  const base = area ? { x: object.x + area[0] * object.w, y: object.y + area[1] * object.h,
    w: area[2] * object.w, h: area[3] * object.h } : object;
  const distance = area ? Math.min(padding, base.w * 0.1, base.h * 0.1) : padding;
  const edge = (object.strokeWidth ?? (object.type === 'sticky' ? 1 : 1.8)) / 2 + 1;
  if (distance <= edge) return;
  const box = inset(base, distance);
  if (!area && (object.type === 'ellipse' && !shape)) {
    const x = (box.w + 2 * edge) / object.w, y = (box.h + 2 * edge) / object.h;
    if (x * x + y * y >= 1) return;
  } else if (!area && shape !== 'rectangle' && distance <= 10 + edge) return;
  const tag = stickyTagBadge(object);
  if (tag) box.h = tag.y - box.y - 3;
  return box;
}

function textContrast(object: BoardObject, appearance: typeof boardBackgrounds[BoardBackground], grid: GridStyle,
  hasMindMap: boolean, isCovered: Occlusion, order: number) {
  const { fontSize, fontWeight, padding, textColor } = textStyle(object);
  if (fontSize < 7 || (object.opacity ?? 1) !== 1) return;
  const onSurface = object.type === 'text' || object.type === 'frame';
  if (onSurface && (grid !== 'none' || hasMindMap || object.type === 'frame' && (object.strokeWidth ?? 1) > 6)) return;
  const label = onSurface
    ? object.type === 'frame' ? { x: object.x + padding, y: object.y - fontSize - 8, w: object.w - 2 * padding, h: fontSize + 4 } : inset(object, padding)
    : opaqueLabelBox(object, padding);
  if (!label || label.w <= 0 || label.h <= 0 || isCovered(label, order, !onSurface)) return;
  const surfaceInk = onSurface && 'ink' in appearance ? appearance.ink : undefined;
  const ink = renderedLabelColor(object, textColor, surfaceInk);
  const ratio = contrast(ink, onSurface ? appearance.surface : objectBodyFill(object));
  if (ratio === undefined) return;
  const threshold = fontSize >= 24 || fontWeight === 700 && fontSize * 3 >= 56 ? 3 : 4.5;
  return { ratio, threshold };
}

export function inspectBoardAccessibility(objects: readonly BoardObject[], background: BoardBackground, grid: GridStyle): BoardAccessibilityReport {
  const report: BoardAccessibilityReport = { findings: [], objects: objects.length, measuredText: 0, unmeasuredText: 0 };
  const ordered = [...objects].sort(orderObjects);
  const isCovered = overlapIndex(ordered);
  const hasMindMap = ordered.some(object => object.mindMapParentId != null);
  const appearance = boardBackgrounds[background];
  for (const [order, object] of ordered.entries()) {
    const objectId = object.id;
    if (object.type === 'image' && object.imageAlt == null) report.findings.push({ kind: 'image-alt', objectId, label: 'Image sans description' });
    if (object.type === 'frame' && !visibleText(object.text)) report.findings.push({ kind: 'frame-title', objectId, label: 'Cadre sans titre' });
    if (!visibleText(object.text)) continue;
    const check = textContrast(object, appearance, grid, hasMindMap, isCovered, order);
    if (!check) report.unmeasuredText++;
    else {
      report.measuredText++;
      if (check.ratio < check.threshold) report.findings.push({ kind: 'text-contrast', objectId, label: textLabel(object.text), ...check });
    }
  }
  return report;
}
