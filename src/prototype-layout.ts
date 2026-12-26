import { shownFrame } from '../server/frame-appearance.mjs';
import { canBePrototypeHotspot } from '../server/prototype-targets.mjs';
import { isPrototypeBranch, normalizePrototypeLabel, prototypeCheckboxLabel } from '../server/validation.mjs';
import type { BoardObject } from './model';
import { t } from './i18n/text.ts';

type PrototypeReference = { id: string; incarnation: number };
type BranchAction = { kind: 'branch'; checkbox: PrototypeReference; andCheckbox?: PrototypeReference;
  checkedTarget: PrototypeReference | null; uncheckedTarget: PrototypeReference | null };
type PrototypeAction = { kind: 'link'; targetId: string; targetIncarnation?: number } | BranchAction | { kind: 'checkbox' };

export type PrototypeInteraction = PrototypeAction & {
  id: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
};
export type PrototypeSceneInteraction = PrototypeInteraction & { incarnation?: number };
export type PrototypeNavigation = Exclude<PrototypeSceneInteraction, { kind: 'checkbox' }>;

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

function screenBounds(object: BoardObject): Screen | undefined {
  if (object.type !== 'frame') return undefined;
  const frame = shownFrame(object);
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

function hotspotLabel(object: BoardObject, target?: BoardObject) {
  const content = structuredText.has(object.type) ? '' : compactLabel(object.text ?? '');
  return content || (target ? compactLabel(t('Ouvrir {name}', { name: compactLabel(target.text ?? '') || t('la zone') })) : t('Continuer'));
}

export function prototypeFrames(objects: readonly BoardObject[]): BoardObject[] {
  return objects.flatMap(object => screenBounds(object)?.frame ?? []);
}

function visibleBounds(object: BoardObject) {
  if (object.opacity !== undefined && (!Number.isFinite(object.opacity) || object.opacity <= 0)) return undefined;
  return bounds(object);
}

function visibleCheckbox(checkbox: BoardObject | undefined, screens: ReadonlyMap<string, Screen>) {
  if (!checkbox || checkbox.prototypeBranch != null || !prototypeCheckboxLabel(checkbox)) return false;
  const box = visibleBounds(checkbox);
  if (!box) return false;
  if (checkbox.frameParentId != null) {
    const owner = screens.get(checkbox.frameParentId);
    return !!owner && overlaps(owner.box, box);
  }
  for (const screen of screens.values()) if (contains(screen.box, box)) return true;
  return false;
}

export function prototypeInteractions(objects: readonly BoardObject[], frameId: string,
  incarnations?: ReadonlyMap<string, number>): PrototypeInteraction[] {
  const screens = new Map<string, Screen>();
  const checkboxes = new Map<string, BoardObject>();
  for (const object of objects) {
    const screen = screenBounds(object);
    if (screen) screens.set(object.id, screen);
    if (object.prototypeControl === 'checkbox') checkboxes.set(object.id, object);
  }
  const screen = screens.get(frameId);
  if (!screen) return [];
  const { frame, box: view, area } = screen;
  const smaller = [...screens.values()].filter(other => overlaps(other.box, view)
    && (other.area < area || (other.area === area && other.frame.id < frameId)));
  const interactions: PrototypeInteraction[] = [];
  const layers = new Map<string, number>();
  const reference = (id: string): PrototypeReference => ({ id, incarnation: incarnations?.get(id) ?? 0 });
  const checkboxVisibility = new Map<string, boolean>();
  function checkboxVisible(id: string) {
    let visible = checkboxVisibility.get(id);
    if (visible === undefined) {
      visible = visibleCheckbox(checkboxes.get(id), screens);
      checkboxVisibility.set(id, visible);
    }
    return visible;
  }
  for (const object of objects) {
    const hasCheckbox = Object.hasOwn(object, 'prototypeControl');
    const branch = object.prototypeBranch;
    if (layers.has(object.id) || (!hasCheckbox && branch == null && object.prototypeTargetId == null)) continue;
    const box = visibleBounds(object);
    if (!box) continue;
    if (object.frameParentId != null) {
      if (object.frameParentId !== frameId || !overlaps(view, box)) continue;
    } else if (!contains(view, box) || smaller.some(other => contains(other.box, box))) continue;

    let action: PrototypeAction;
    let label: string;
    if (hasCheckbox) {
      const checkboxLabel = prototypeCheckboxLabel(object);
      if (!checkboxLabel || object.prototypeBranch != null) continue;
      action = { kind: 'checkbox' };
      label = checkboxLabel;
    } else {
      if (!canBePrototypeHotspot(object) || (object.type === 'text' && !object.text?.trim())) continue;
      if (branch != null) {
        if (object.prototypeTargetId != null || !isPrototypeBranch(branch)) continue;
        const { checkboxId, checkedTargetId, uncheckedTargetId, andCheckboxId } = branch;
        if (!checkboxVisible(checkboxId) || (andCheckboxId !== undefined && !checkboxVisible(andCheckboxId))) continue;
        const checkedTarget = screens.has(checkedTargetId) ? reference(checkedTargetId) : null;
        const uncheckedTarget = screens.has(uncheckedTargetId) ? reference(uncheckedTargetId) : null;
        if (!checkedTarget && !uncheckedTarget) continue;
        action = { kind: 'branch', checkbox: reference(checkboxId), checkedTarget, uncheckedTarget,
          ...(andCheckboxId !== undefined && { andCheckbox: reference(andCheckboxId) }) };
        label = hotspotLabel(object);
      } else {
        const target = object.prototypeTargetId == null ? undefined : screens.get(object.prototypeTargetId)?.frame;
        if (!target) continue;
        action = { kind: 'link', targetId: target.id, ...(incarnations && { targetIncarnation: reference(target.id).incarnation }) };
        label = hotspotLabel(object, target);
      }
    }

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

function samePlacement(first: PrototypeSceneInteraction, second: PrototypeSceneInteraction) {
  return first.id === second.id && first.kind === second.kind && first.incarnation === second.incarnation && first.label === second.label
    && first.left === second.left && first.top === second.top && first.width === second.width && first.height === second.height;
}

function sameReference(first: PrototypeReference | null | undefined, second: PrototypeReference | null | undefined) {
  return first?.id === second?.id && first?.incarnation === second?.incarnation;
}

function sameBranchCheckboxes(first: BranchAction, second: BranchAction) {
  return sameReference(first.checkbox, second.checkbox) && sameReference(first.andCheckbox, second.andCheckbox);
}

function sameInteraction(first: PrototypeSceneInteraction, second: PrototypeSceneInteraction) {
  if (!samePlacement(first, second)) return false;
  if (first.kind === 'link') return second.kind === 'link' && first.targetId === second.targetId && first.targetIncarnation === second.targetIncarnation;
  if (first.kind === 'branch') return second.kind === 'branch' && sameBranchCheckboxes(first, second)
    && sameReference(first.checkedTarget, second.checkedTarget) && sameReference(first.uncheckedTarget, second.uncheckedTarget);
  return true;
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
  return current.flatMap(item => {
    const old = oldById.get(item.id);
    if (!old) return [];
    const available = currentInteraction(old, item);
    if (!available) return [];
    // Include the control itself in the ordered comparison, so changing which one is above also invalidates it.
    const oldOverlap = rendered.filter(other => overlappingInteraction(old, other));
    const overlap = current.filter(other => overlappingInteraction(item, other));
    return oldOverlap.length === overlap.length && oldOverlap.every((other, index) => currentInteraction(other, overlap[index])) ? [available] : [];
  });
}

function currentInteraction(rendered: PrototypeSceneInteraction, current: PrototypeSceneInteraction): PrototypeSceneInteraction | null {
  if (sameInteraction(rendered, current)) return current;
  if (rendered.kind !== 'branch' || current.kind !== 'branch' || !samePlacement(rendered, current)
    || !sameBranchCheckboxes(rendered, current)) return null;
  const checkedTarget = sameReference(rendered.checkedTarget, current.checkedTarget) ? current.checkedTarget : null;
  const uncheckedTarget = sameReference(rendered.uncheckedTarget, current.uncheckedTarget) ? current.uncheckedTarget : null;
  return checkedTarget || uncheckedTarget ? { ...current, checkedTarget, uncheckedTarget } : null;
}

export function prototypeNavigationTarget(action: PrototypeNavigation, checked: ReadonlyMap<string, number>,
  incarnations: ReadonlyMap<string, number>) {
  const current = (id: string, incarnation: number) => (incarnations.get(id) ?? 0) === incarnation;
  if (action.kind === 'link') return action.targetIncarnation === undefined || current(action.targetId, action.targetIncarnation)
    ? action.targetId : null;
  const { checkbox, andCheckbox, checkedTarget, uncheckedTarget } = action;
  if (!current(checkbox.id, checkbox.incarnation) || (andCheckbox && !current(andCheckbox.id, andCheckbox.incarnation))) return null;
  const allChecked = checked.get(checkbox.id) === checkbox.incarnation
    && (!andCheckbox || checked.get(andCheckbox.id) === andCheckbox.incarnation);
  const target = allChecked ? checkedTarget : uncheckedTarget;
  return target && current(target.id, target.incarnation) ? target.id : null;
}
