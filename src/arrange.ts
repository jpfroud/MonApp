import { readingOrder } from './area-layout.ts';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';
import type { BoardObject, BoardOperation, Point } from './model';
import { isConnectionLine } from './connection-line.ts';
import { frameMoveSelection, frameTranslation } from './frame-layout.ts';
import { t } from './i18n/text.ts';

export type PackingArrangement = 'pack-row' | 'pack-column' | 'pack-grid' | 'pack-type';
export type Arrangement = 'group' | 'ungroup' | 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'spread-x' | 'spread-y' | 'front' | 'back' | PackingArrangement;
type Axis = 'x' | 'y';
type Bounds = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type ObjectPatch = Pick<Extract<BoardOperation, { kind: 'update' }>, 'objectId' | 'patch' | 'expectedFrameLayout'>;
type PackingUnit = { members: BoardObject[]; bounds: Bounds; type: BoardObject['type'] | 'mixed' };

export function isPackingArrangement(action: Arrangement): action is PackingArrangement {
  return action === 'pack-row' || action === 'pack-column' || action === 'pack-grid' || action === 'pack-type';
}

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

/** Nœuds repliés sous ces nœuds choisis : ils suivent celui qui les montre, sans être visibles eux-mêmes. */
export function foldedBranches(objects: readonly BoardObject[], hidden: ReadonlySet<string>, selection: readonly BoardObject[]) {
  const taken = new Set(selection.map(object => object.id));
  const children = new Map<string, BoardObject[]>();
  for (const object of objects) {
    if (!object.mindMapParentId || !hidden.has(object.id) || taken.has(object.id)) continue;
    const siblings = children.get(object.mindMapParentId);
    if (siblings) siblings.push(object);
    else children.set(object.mindMapParentId, [object]);
  }
  const folded: BoardObject[] = [];
  const pending = children.size ? selection.filter(object => object.mindMapParentId !== undefined).map(object => object.id) : [];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    for (const child of children.get(id) ?? []) {
      if (taken.has(child.id)) continue;
      taken.add(child.id);
      folded.push(child);
      pending.push(child.id);
    }
  }
  return folded;
}

/** Le premier nœud choisi dont celui-ci descend : une idée et sa descendance bougent d’un bloc. */
function branchLeader(object: BoardObject, members: ReadonlyMap<string, BoardObject>) {
  let leader = object;
  const seen = new Set([object.id]);
  for (let parent = object.mindMapParentId; parent && !seen.has(parent) && members.has(parent); parent = leader.mindMapParentId) {
    seen.add(parent);
    leader = members.get(parent)!;
  }
  return leader;
}

/** Cadre visible, rotation comprise. */
function positionBounds(object: BoardObject, indexed: Map<string, BoardObject>): Bounds {
  if (!isConnectionLine(object)) return rotatedShapeBounds(object) as Bounds;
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

/** Cadre de ce qu’on voit d’un ensemble : un nœud replié suit, sans compter dans la mesure. */
function shownBounds(members: BoardObject[], indexed: Map<string, BoardObject>, folded: ReadonlySet<string>) {
  const shown = members.filter(object => !folded.has(object.id));
  return (shown.length ? shown : members).map(object => positionBounds(object, indexed)).reduce(mergeBounds);
}

function unitsFor(selection: BoardObject[], indexed: Map<string, BoardObject>, folded: ReadonlySet<string>) {
  const chosen = new Map(selection.map(object => [object.id, object]));
  // Un groupe et une branche se réunissent dès qu’ils partagent un objet.
  const parents = new Map<string, string>();
  const root = (id: string): string => { let at = id; while (parents.has(at) && parents.get(at) !== at) at = parents.get(at)!; return at; };
  const join = (a: string, b: string) => { const [first, second] = [root(a), root(b)]; if (first !== second) parents.set(first, second); };
  for (const object of selection) {
    if (object.groupId) join(object.id, `group:${object.groupId}`);
    if (object.mindMapParentId && chosen.has(object.mindMapParentId)) join(object.id, object.mindMapParentId);
  }
  const groups = new Map<string, BoardObject[]>();
  for (const object of selection) {
    const id = root(object.id);
    const members = groups.get(id);
    if (members) members.push(object);
    else groups.set(id, [object]);
  }
  return Array.from(groups.values(), members => {
    const ids = new Set(members.map(object => object.id));
    if (members.some(object => ['line', 'arrow', 'connector'].includes(object.type) && [object.fromId, object.toId].some(id => id && indexed.has(id) && !ids.has(id)))) {
      throw new Error(t('Groupez le connecteur et ses objets reliés avant de les aligner ou de les espacer.'));
    }
    return { members, bounds: shownBounds(members, indexed, folded) };
  });
}

function packingUnits(objects: BoardObject[], selection: BoardObject[], folded: ReadonlySet<string>): PackingUnit[] {
  const layout = frameMoveSelection(objects, selection.map(object => object.id));
  if (!layout.ok) throw new Error(layout.error.message);

  const parents = new Map(layout.objects.map(object => [object.id, object.id]));
  const groups = new Map<string, string>();
  function root(id: string): string {
    const parent = parents.get(id)!;
    if (parent === id) return id;
    const leader = root(parent);
    parents.set(id, leader);
    return leader;
  }
  for (const object of layout.objects) {
    const frame = object.frameParentId;
    if (frame && parents.has(frame)) parents.set(root(object.id), root(frame));
    const idea = object.mindMapParentId;
    if (idea && parents.has(idea)) parents.set(root(object.id), root(idea));
    const group = object.groupId;
    if (!group) continue;
    const member = groups.get(group);
    if (member) parents.set(root(object.id), root(member));
    else groups.set(group, object.id);
  }

  const membersByUnit = new Map<string, BoardObject[]>();
  for (const object of layout.objects) {
    const id = root(object.id);
    const members = membersByUnit.get(id);
    if (members) members.push(object);
    else membersByUnit.set(id, [object]);
  }

  const indexed = new Map(objects.map(object => [object.id, object]));
  const units: PackingUnit[] = [];
  for (const members of membersByUnit.values()) {
    const [first] = members;
    // A standalone two-ended connector follows its anchors without moving its stored coordinates.
    if (members.length === 1 && !first.groupId && isConnectionLine(first)
      && first.fromId && first.toId && indexed.has(first.fromId) && indexed.has(first.toId)) continue;
    const ids = new Set(members.map(object => object.id));
    if (members.some(object => isConnectionLine(object) && [object.fromId, object.toId].some(id => id && indexed.has(id) && !ids.has(id)))) {
      throw new Error(t('Placez le connecteur et ses points d’ancrage dans le même groupe ou la même zone avant de les ranger.'));
    }
    const types = new Set(members.filter(object => !object.frameParentId || !ids.has(object.frameParentId)).map(object => object.type));
    units.push({ members, bounds: shownBounds(members, indexed, folded),
      type: types.size === 1 ? types.values().next().value! : 'mixed' });
  }
  return units;
}

const packingGap = 24;
type Placement = { unit: PackingUnit; at: Point };

function packLine(units: PackingUnit[], origin: Point, axis: Axis): Placement[] {
  const size = axis === 'x' ? 'w' : 'h';
  let next = origin[axis];
  return units.map(unit => {
    const at = { ...origin, [axis]: next };
    next += unit.bounds[size] + packingGap;
    return { unit, at };
  });
}

function packGrid(units: PackingUnit[], origin: Point): Placement[] {
  const columns = Math.ceil(Math.sqrt(units.length));
  const widths = Array<number>(columns).fill(0);
  const heights = Array<number>(Math.ceil(units.length / columns)).fill(0);
  units.forEach(({ bounds }, index) => {
    const column = index % columns, row = Math.floor(index / columns);
    widths[column] = Math.max(widths[column], bounds.w);
    heights[row] = Math.max(heights[row], bounds.h);
  });
  const offsets = (sizes: number[], origin: number) => sizes.map(size => {
    const start = origin;
    origin += size + packingGap;
    return start;
  });
  const xs = offsets(widths, origin.x), ys = offsets(heights, origin.y);
  return units.map((unit, index) => ({ unit, at: { x: xs[index % columns], y: ys[Math.floor(index / columns)] } }));
}

function packByType(units: PackingUnit[], origin: Point): Placement[] {
  const buckets = new Map<PackingUnit['type'], PackingUnit[]>();
  for (const unit of units) {
    const members = buckets.get(unit.type);
    if (members) members.push(unit);
    else buckets.set(unit.type, [unit]);
  }
  let y = origin.y;
  return Array.from(buckets.values()).flatMap(members => {
    const row = packLine(members, { x: origin.x, y }, 'x');
    y += Math.max(...members.map(unit => unit.bounds.h)) + 2 * packingGap;
    return row;
  });
}

function pack(objects: BoardObject[], selection: BoardObject[], action: PackingArrangement, folded: ReadonlySet<string>): ObjectPatch[] {
  const units = packingUnits(objects, selection, folded);
  if (units.length < 2) return [];
  const axis = action === 'pack-row' ? 'x' : 'y';
  const cross = axis === 'x' ? 'y' : 'x';
  // Sur une même rangée, un reste de calcul ne doit pas changer l’ordre : ranger deux fois ne bouge plus rien.
  const place = (unit: PackingUnit, along: Axis) => Math.round(unit.bounds[along] * 1000);
  units.sort((first, second) => place(first, axis) - place(second, axis) || place(first, cross) - place(second, cross));
  // Posée à la main, une rangée n’est jamais tout à fait droite : elle se lit quand même de gauche à droite.
  if (action === 'pack-grid' || action === 'pack-type') {
    const read = readingOrder(units.map(unit => ({ ...unit.bounds, unit })));
    units.splice(0, units.length, ...read.map(({ unit }) => unit));
  }
  const origin = units.map(unit => unit.bounds).reduce(mergeBounds);
  const layout = action === 'pack-grid' ? packGrid(units, origin) : action === 'pack-type' ? packByType(units, origin) : packLine(units, origin, axis);
  return layout.flatMap(({ unit, at }) => {
    const delta = { x: at.x - unit.bounds.x, y: at.y - unit.bounds.y };
    if (Math.abs(delta.x) < 1e-7 && Math.abs(delta.y) < 1e-7) return [];
    const translation = frameTranslation(unit.members, delta);
    if (!translation.ok) throw new Error(translation.error.message);
    return translation.operations.map(({ objectId, patch, expectedFrameLayout }) => ({ objectId, patch, expectedFrameLayout }));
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
  if (changes.some(change => Math.abs(change.patch.layer ?? 0) > 1e8)) throw new Error(t('Le calque est à la limite de l’ordre disponible.'));
  return changes;
}

const alignment: Record<'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom', [Axis, number]> = {
  left: ['x', 0], center: ['x', 0.5], right: ['x', 1], top: ['y', 0], middle: ['y', 0.5], bottom: ['y', 1],
};

function translate(members: BoardObject[], axis: Axis, distance: number): ObjectPatch[] {
  if (Math.abs(distance) < 1e-7) return [];
  return members.map(object => ({ objectId: object.id, patch: { [axis]: object[axis] + distance } }));
}

/** `branches` : la même sélection avec la descendance de ses idées. Au sein d’une seule carte, chaque nœud choisi se range pour lui-même. */
export function arrange(objects: BoardObject[], selection: BoardObject[], action: Arrangement, branches = selection, folded: ReadonlySet<string> = new Set()): ObjectPatch[] {
  if (!selection.length) return [];
  if (action !== 'group' && action !== 'ungroup' && action !== 'front' && action !== 'back') {
    const chosen = new Map(branches.map(object => [object.id, object]));
    if (new Set(branches.map(object => branchLeader(object, chosen).id)).size > 1) selection = branches;
    else {
      // Une seule idée de tête : sans ce lien, ses nœuds restent des objets distincts.
      const loose = (object: BoardObject) => object.mindMapParentId ? { ...object, mindMapParentId: null } : object;
      selection = selection.map(loose);
      objects = objects.map(loose);
    }
  }
  if (action === 'group') {
    if (arrangementUnitCount(selection) < 2) return [];
    const groupId = crypto.randomUUID();
    return selection.map(object => ({ objectId: object.id, patch: { groupId } }));
  }
  if (action === 'ungroup') return selection.filter(object => !!object.groupId).map(object => ({ objectId: object.id, patch: { groupId: null } }));
  if (action === 'front' || action === 'back') return layers(objects, selection, action);
  if (isPackingArrangement(action)) return pack(objects, selection, action, folded);

  const units = unitsFor(selection, new Map(objects.map(object => [object.id, object])), folded);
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
