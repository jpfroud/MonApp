import type { BoardObject, BoardOperation } from './model';

export type Arrangement = 'group' | 'ungroup' | 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'spread-x' | 'spread-y' | 'front' | 'back';
type Axis = 'x' | 'y';
type Bounds = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type ObjectPatch = Pick<Extract<BoardOperation, { kind: 'update' }>, 'objectId' | 'patch'>;

export function selectionWithGroups(objects: BoardObject[], selectedIds: string[]) {
  if (!selectedIds.length) return [];
  const ids = new Set(selectedIds);
  const groups = new Set(objects.filter(object => ids.has(object.id) && object.groupId).map(object => object.groupId));
  return objects.filter(object => ids.has(object.id) || !!object.groupId && groups.has(object.groupId));
}

export function hiddenMembersOfSelectedGroups(objects: readonly BoardObject[], visible: readonly BoardObject[], selectedIds: readonly string[]) {
  const selected = new Set(selectedIds);
  const visibleIds = new Set<string>();
  const selectedGroups = new Set<string>();
  const partialGroups = new Set<string>();
  for (const object of visible) {
    visibleIds.add(object.id);
    if (!object.groupId) continue;
    (selected.has(object.id) ? selectedGroups : partialGroups).add(object.groupId);
  }
  for (const group of partialGroups) selectedGroups.delete(group);
  return selectedGroups.size ? objects.filter(object => object.groupId && selectedGroups.has(object.groupId)
    && !visibleIds.has(object.id) && !selected.has(object.id)) : [];
}

export function arrangementUnitCount(selection: BoardObject[]) {
  return new Set(selection.map(object => object.groupId ? `group:${object.groupId}` : `object:${object.id}`)).size;
}

function positionBounds(object: BoardObject, indexed: Map<string, BoardObject>): Bounds {
  if (!['line', 'arrow', 'connector'].includes(object.type)) return object;
  const from = object.fromId ? indexed.get(object.fromId) : undefined;
  const to = object.toId ? indexed.get(object.toId) : undefined;
  const [start, end] = object.points ?? [];
  const x1 = from ? from.x + from.w / 2 : object.x + (start?.x ?? 0);
  const y1 = from ? from.y + from.h / 2 : object.y + (start?.y ?? 0);
  const x2 = to ? to.x + to.w / 2 : object.x + (end?.x ?? object.w);
  const y2 = to ? to.y + to.h / 2 : object.y + (end?.y ?? object.h);
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

function mergeBounds(a: Bounds, b: Bounds): Bounds {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function unitsFor(selection: BoardObject[], indexed: Map<string, BoardObject>) {
  const groups = new Map<string, BoardObject[]>();
  for (const object of selection) {
    const id = object.groupId ? `group:${object.groupId}` : `object:${object.id}`;
    const members = groups.get(id);
    if (members) members.push(object);
    else groups.set(id, [object]);
  }
  return Array.from(groups.values(), members => {
    const ids = new Set(members.map(object => object.id));
    if (members.some(object => ['line', 'arrow', 'connector'].includes(object.type) && [object.fromId, object.toId].some(id => id && indexed.has(id) && !ids.has(id)))) {
      throw new Error('Groupez le connecteur et ses objets reliés avant de les aligner ou de les espacer.');
    }
    return { members, bounds: members.map(object => positionBounds(object, indexed)).reduce(mergeBounds) };
  });
}

function layers(objects: BoardObject[], selection: BoardObject[], action: 'front' | 'back'): ObjectPatch[] {
  const selectedIds = new Set(selection.map(object => object.id));
  const changes: ObjectPatch[] = [];
  // Frames remain behind the board content. Their order is editable within that layer.
  for (const frames of [false, true]) {
    const ordered = objects.filter(object => (object.type === 'frame') === frames).sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
    const moving = ordered.filter(object => selectedIds.has(object.id));
    const stationary = ordered.filter(object => !selectedIds.has(object.id));
    if (!moving.length || !stationary.length) continue;
    const front = action === 'front';
    const target = front ? [...stationary, ...moving] : [...moving, ...stationary];
    if (target.every((object, index) => object === ordered[index])) continue;
    const boundary = front ? stationary.at(-1)! : stationary[0];
    const initial = (boundary.layer ?? 0) + (front ? 1 : -moving.length);
    moving.forEach((object, index) => changes.push({ objectId: object.id, patch: { layer: initial + index } }));
  }
  if (changes.some(change => Math.abs(change.patch.layer ?? 0) > 1e8)) throw new Error('Le calque est à la limite de l’ordre disponible.');
  return changes;
}

const alignment: Record<'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom', [Axis, number]> = {
  left: ['x', 0], center: ['x', 0.5], right: ['x', 1], top: ['y', 0], middle: ['y', 0.5], bottom: ['y', 1],
};

function translate(members: BoardObject[], axis: Axis, distance: number): ObjectPatch[] {
  if (Math.abs(distance) < 1e-7) return [];
  return members.map(object => ({ objectId: object.id, patch: { [axis]: object[axis] + distance } }));
}

export function arrange(objects: BoardObject[], selection: BoardObject[], action: Arrangement): ObjectPatch[] {
  if (!selection.length) return [];
  if (action === 'group') {
    if (arrangementUnitCount(selection) < 2) return [];
    const groupId = crypto.randomUUID();
    return selection.map(object => ({ objectId: object.id, patch: { groupId } }));
  }
  if (action === 'ungroup') return selection.filter(object => !!object.groupId).map(object => ({ objectId: object.id, patch: { groupId: null } }));
  if (action === 'front' || action === 'back') return layers(objects, selection, action);

  const units = unitsFor(selection, new Map(objects.map(object => [object.id, object])));
  if (units.length < 2) return [];
  if (action === 'spread-x' || action === 'spread-y') {
    if (units.length < 3) return [];
    const axis = action === 'spread-x' ? 'x' : 'y';
    const size = axis === 'x' ? 'w' : 'h';
    units.sort((a, b) => a.bounds[axis] - b.bounds[axis]);
    const first = units[0].bounds;
    const last = units.at(-1)!.bounds;
    const occupied = units.reduce((sum, unit) => sum + unit.bounds[size], 0);
    const gap = Math.max(0, (last[axis] + last[size] - first[axis] - occupied) / (units.length - 1));
    let next = first[axis];
    return units.flatMap(({ members, bounds }) => {
      const changes = translate(members, axis, next - bounds[axis]);
      next += bounds[size] + gap;
      return changes;
    });
  }

  const [axis, ratio] = alignment[action];
  const size = axis === 'x' ? 'w' : 'h';
  const whole = units.map(unit => unit.bounds).reduce(mergeBounds);
  const target = whole[axis] + whole[size] * ratio;
  return units.flatMap(({ members, bounds }) => translate(members, axis, target - bounds[axis] - bounds[size] * ratio));
}
