import { t } from './i18n/text.ts';
export const bpmnShapeKinds = [
  'bpmn-start', 'bpmn-intermediate', 'bpmn-end', 'bpmn-timer', 'bpmn-task', 'bpmn-user-task', 'bpmn-exclusive', 'bpmn-parallel',
] as const;

export type BpmnShapeKind = typeof bpmnShapeKinds[number];

export const bpmnShapeLabels: Readonly<Record<BpmnShapeKind, string>> = {
  'bpmn-start': t('Événement de début'),
  'bpmn-intermediate': t('Événement intermédiaire'),
  'bpmn-end': t('Événement de fin'),
  'bpmn-timer': t('Événement temporisé'),
  'bpmn-task': t('Tâche'),
  'bpmn-user-task': t('Tâche utilisateur'),
  'bpmn-exclusive': t('Passerelle exclusive'),
  'bpmn-parallel': t('Passerelle parallèle'),
};

type Point = { x: number; y: number };
type Box = Point & { w: number; h: number };

export type BpmnMarker =
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; strokeFactor: number }
  | { kind: 'polyline'; points: Point[]; strokeFactor: number };

export interface BpmnGeometry {
  body: Box;
  label: Box;
  center: Point;
  outline: 'ellipse' | 'diamond' | 'rounded-rectangle';
  radius: number;
  strokeFactor: number;
  markers: BpmnMarker[];
}

type SymbolObject = Box & { type: string; shape?: unknown };
const objectGeometry = new WeakMap<SymbolObject, Box & { shape: BpmnShapeKind; geometry: BpmnGeometry }>();

export function bpmnObjectGeometry(object: SymbolObject) {
  const { type, shape, x, y, w, h } = object;
  if ((type !== 'rect' && type !== 'ellipse') || !isBpmnShape(shape)) return;
  const cached = objectGeometry.get(object);
  if (cached && cached.shape === shape && cached.x === x && cached.y === y && cached.w === w && cached.h === h) return cached.geometry;
  const geometry = bpmnGeometry(shape, object);
  objectGeometry.set(object, { shape, x, y, w, h, geometry });
  return geometry;
}

const kinds: ReadonlySet<unknown> = new Set(bpmnShapeKinds);

export function isBpmnShape(value: unknown): value is BpmnShapeKind {
  return kinds.has(value);
}

function ellipse({ x, y }: Point, radius: number, strokeFactor = 1): BpmnMarker {
  return { kind: 'ellipse', cx: x, cy: y, rx: radius, ry: radius, strokeFactor };
}

function polyline(points: Point[], strokeFactor = 1): BpmnMarker {
  return { kind: 'polyline', points, strokeFactor };
}

function taskGeometry(shape: 'bpmn-task' | 'bpmn-user-task', body: Box): BpmnGeometry {
  const { x, y, w, h } = body;
  const unit = Math.min(w, h);
  const radius = Math.min(10, unit / 2);
  const cornerInset = radius * (1 - Math.SQRT1_2);
  const center = { x: x + w / 2, y: y + h / 2 };
  const user = shape === 'bpmn-user-task';
  const horizontal = Math.max(w * 0.1, cornerInset);
  // À la taille posée par défaut, trois lignes tiennent dans une tâche et deux sous le repère « utilisateur ».
  const top = Math.max(user ? unit * 0.31 : h * 0.12, cornerInset);
  const bottom = Math.max(h * (user ? 0.08 : 0.12), cornerInset);
  const label = { x: x + horizontal, y: y + top, w: w - horizontal * 2, h: h - top - bottom };
  const markers: BpmnMarker[] = [];
  if (user && unit > 0) {
    const mx = x + unit * 0.23;
    const my = y + unit * 0.15;
    markers.push(ellipse({ x: mx, y: my }, unit * 0.04));
    markers.push(polyline([
      { x: mx - unit * 0.08, y: my + unit * 0.15 },
      { x: mx - unit * 0.067, y: my + unit * 0.09 },
      { x: mx - unit * 0.031, y: my + unit * 0.067 },
      { x: mx + unit * 0.031, y: my + unit * 0.067 },
      { x: mx + unit * 0.067, y: my + unit * 0.09 },
      { x: mx + unit * 0.08, y: my + unit * 0.15 },
    ]));
  }
  return { body, label, center, outline: 'rounded-rectangle', radius, strokeFactor: 1, markers };
}

function symbolMarkers(shape: BpmnShapeKind, center: Point, size: number): BpmnMarker[] {
  if (!size) return [];
  const { x, y } = center;
  if (shape === 'bpmn-exclusive') {
    const span = size * 0.16;
    return [polyline([{ x: x - span, y: y - span }, { x: x + span, y: y + span }], 1.4),
      polyline([{ x: x + span, y: y - span }, { x: x - span, y: y + span }], 1.4)];
  }
  if (shape === 'bpmn-parallel') {
    const span = size * 0.22;
    return [polyline([{ x: x - span, y }, { x: x + span, y }], 1.4),
      polyline([{ x, y: y - span }, { x, y: y + span }], 1.4)];
  }
  if (shape === 'bpmn-intermediate') return [ellipse(center, size * 0.4)];
  if (shape === 'bpmn-timer') return [ellipse(center, size * 0.4), ellipse(center, size * 0.24),
    polyline([{ x, y: y - size * 0.14 }, center, { x: x + size * 0.11, y: y + size * 0.069 }])];
  return [];
}

export function bpmnGeometry(shape: BpmnShapeKind, box: Box): BpmnGeometry {
  const { x, y } = box;
  const w = Math.max(0, box.w), h = Math.max(0, box.h);
  if (shape === 'bpmn-task' || shape === 'bpmn-user-task') return taskGeometry(shape, { x, y, w, h });

  // Keep a stable label band so changing the label cannot move an attached connector.
  const labelHeight = Math.min(32, h * 0.28);
  const gap = Math.min(5, h * 0.06);
  const size = Math.min(w, h - labelHeight - gap);
  const body = { x: x + (w - size) / 2, y: y + (h - size - gap - labelHeight) / 2, w: size, h: size };
  const center = { x: body.x + size / 2, y: body.y + size / 2 };
  return {
    body, center, label: { x, y: body.y + size + gap, w, h: labelHeight },
    outline: shape === 'bpmn-exclusive' || shape === 'bpmn-parallel' ? 'diamond' : 'ellipse',
    radius: 0, strokeFactor: shape === 'bpmn-end' ? 2.5 : 1, markers: symbolMarkers(shape, center, size),
  };
}

export function bpmnOutlineAnchor({ body, center, outline, radius }: BpmnGeometry, toward: Point): Point {
  const dx = toward.x - center.x, dy = toward.y - center.y;
  const direction = Math.hypot(dx, dy);
  const halfW = body.w / 2, halfH = body.h / 2;
  if (!direction || !halfW || !halfH) return center;
  const u = Math.abs(dx / direction), v = Math.abs(dy / direction);
  let extent;
  if (outline === 'ellipse') extent = 1 / Math.hypot(u / halfW, v / halfH);
  else if (outline === 'diamond') extent = 1 / (u / halfW + v / halfH);
  else {
    extent = Math.min(halfW / u, halfH / v);
    const cornerX = halfW - radius, cornerY = halfH - radius;
    if (u * extent > cornerX && v * extent > cornerY) {
      const projection = u * cornerX + v * cornerY;
      const normal = u * cornerY - v * cornerX;
      extent = projection + Math.sqrt(Math.max(0, radius ** 2 - normal ** 2));
    }
  }
  return { x: center.x + dx / direction * extent, y: center.y + dy / direction * extent };
}

export function bpmnContains({ body, center, outline, radius }: BpmnGeometry, point: Point, margin = 0): boolean {
  if (!body.w || !body.h) return false;
  const halfW = body.w / 2, halfH = body.h / 2;
  const x = Math.abs(point.x - center.x), y = Math.abs(point.y - center.y);
  if (outline === 'ellipse') return Math.hypot(x / (halfW + margin), y / (halfH + margin)) <= 1;
  if (outline === 'diamond') return x / (halfW + margin) + y / (halfH + margin) <= 1;
  return Math.hypot(Math.max(0, x - halfW + radius), Math.max(0, y - halfH + radius)) <= radius + margin;
}
