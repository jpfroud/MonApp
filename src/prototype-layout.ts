import { canBePrototypeHotspot } from '../server/prototype-targets.mjs';
import { normalizePrototypeLabel, prototypeCheckboxLabel } from '../server/validation.mjs';
import type { BoardObject } from './model';

type PrototypeAction = { kind: 'link'; targetId: string } | { kind: 'checkbox' };

export type PrototypeInteraction = PrototypeAction & {
  id: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
};
export type PrototypeSceneInteraction = PrototypeInteraction & { incarnation?: number };

type Box = { left: number; top: number; right: number; bottom: number };
type Screen = { frame: BoardObject; box: Box; area: number };

const hotspotLimit = 100;
const labelLimit = 120;
const structuredText = new Set(['table', 'code', 'document', 'chart']);

function bounds(object: BoardObject): Box | undefined {
  const { x, y, w, h } = object;
  const right = x + w;
  const bottom = y + h;
  if (![x, y, w, h, right, bottom].every(Number.isFinite) || w <= 0 || h <= 0 || right <= x || bottom <= y) return undefined;
  return { left: x, top: y, right, bottom };
}

function contains(outer: Box, inner: Box) {
  return outer.left <= inner.left && outer.top <= inner.top && outer.right >= inner.right && outer.bottom >= inner.bottom;
}

function overlaps(first: Box, second: Box) {
  return first.left < second.right && first.top < second.bottom && first.right > second.left && first.bottom > second.top;
}

function screenBounds(frame: BoardObject): Screen | undefined {
  if (frame.type !== 'frame') return undefined;
  const box = bounds(frame);
  const area = frame.w * frame.h;
  return box && Number.isFinite(area) ? { frame, box, area } : undefined;
}

function percent(value: number, origin: number, size: number) {
  return Math.max(0, Math.min(100, (value - origin) / size * 100));
}

function compactLabel(value: string) {
  return Array.from(normalizePrototypeLabel(value)).slice(0, labelLimit).join('');
}

function hotspotLabel(object: BoardObject, target: BoardObject) {
  const content = structuredText.has(object.type) ? '' : compactLabel(object.text ?? '');
  return content || compactLabel(`Ouvrir ${compactLabel(target.text ?? '') || 'le cadre'}`);
}

export function prototypeFrames(objects: readonly BoardObject[]): BoardObject[] {
  return objects.filter(object => screenBounds(object));
}

export function prototypeInteractions(objects: readonly BoardObject[], frameId: string): PrototypeInteraction[] {
  const screens = new Map<string, Screen>();
  for (const object of objects) {
    const screen = screenBounds(object);
    if (screen) screens.set(object.id, screen);
  }
  const screen = screens.get(frameId);
  if (!screen) return [];
  const { frame, box: view, area } = screen;
  const smaller = [...screens.values()].filter(other => overlaps(other.box, view)
    && (other.area < area || (other.area === area && other.frame.id < frameId)));
  const interactions: PrototypeInteraction[] = [];
  const layers = new Map<string, number>();
  for (const object of objects) {
    if (layers.has(object.id) || (object.opacity !== undefined && (!Number.isFinite(object.opacity) || object.opacity <= 0))) continue;
    let action: PrototypeAction;
    let label: string;
    if (Object.hasOwn(object, 'prototypeControl')) {
      const checkboxLabel = prototypeCheckboxLabel(object);
      if (!checkboxLabel) continue;
      action = { kind: 'checkbox' };
      label = checkboxLabel;
    } else {
      if (object.prototypeTargetId == null || !canBePrototypeHotspot(object) || (object.type === 'text' && !object.text?.trim())) continue;
      const target = screens.get(object.prototypeTargetId)?.frame;
      if (!target) continue;
      action = { kind: 'link', targetId: target.id };
      label = hotspotLabel(object, target);
    }
    const box = bounds(object);
    if (!box) continue;
    if (object.frameParentId != null) {
      if (object.frameParentId !== frameId || !overlaps(view, box)) continue;
    } else if (!contains(view, box) || smaller.some(other => contains(other.box, box))) continue;

    const left = percent(Math.max(box.left, view.left), frame.x, frame.w);
    const top = percent(Math.max(box.top, view.top), frame.y, frame.h);
    const width = percent(Math.min(box.right, view.right), frame.x, frame.w) - left;
    const height = percent(Math.min(box.bottom, view.bottom), frame.y, frame.h) - top;
    if (width <= 0 || height <= 0) continue;
    interactions.push({ ...action, id: object.id, label, left, top, width, height });
    layers.set(object.id, object.layer ?? 0);
  }
  // Keep the controls painted on top, including ties drawn later in board order.
  return interactions.sort((first, second) => (layers.get(first.id) ?? 0) - (layers.get(second.id) ?? 0)).slice(-hotspotLimit);
}

function sameInteraction(first: PrototypeSceneInteraction, second: PrototypeSceneInteraction) {
  return first.id === second.id && first.kind === second.kind && first.incarnation === second.incarnation && first.label === second.label
    && first.left === second.left && first.top === second.top && first.width === second.width && first.height === second.height
    && (first.kind === 'checkbox' || (second.kind === 'link' && first.targetId === second.targetId));
}

export function samePrototypeInteractions(first: readonly PrototypeSceneInteraction[], second: readonly PrototypeSceneInteraction[]) {
  return first.length === second.length && first.every((item, index) => sameInteraction(item, second[index]));
}

function overlappingInteraction(first: PrototypeInteraction, second: PrototypeInteraction) {
  return first.left < second.left + second.width && second.left < first.left + first.width
    && first.top < second.top + second.height && second.top < first.top + first.height;
}

export function currentPrototypeInteractions(rendered: readonly PrototypeSceneInteraction[], current: readonly PrototypeSceneInteraction[]) {
  if (samePrototypeInteractions(rendered, current)) return current;
  const oldById = new Map(rendered.map(item => [item.id, item]));
  return current.filter(item => {
    const old = oldById.get(item.id);
    if (!old || !sameInteraction(old, item)) return false;
    // Include the control itself in the ordered comparison, so changing which one is above also invalidates it.
    return samePrototypeInteractions(rendered.filter(other => overlappingInteraction(old, other)),
      current.filter(other => overlappingInteraction(item, other)));
  });
}
