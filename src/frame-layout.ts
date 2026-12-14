import type { BoardObject, FrameDropGuard, Point } from './model';

const depthLimit = 12;
const memberLimit = 200;
const coordinateLimit = 1e8;

const errors = {
  frame_layout_changed: 'La sélection a changé. Sélectionnez de nouveau les objets à déplacer.',
  frame_layout_locked: 'Déverrouillez le cadre et les objets concernés avant le déplacement.',
  frame_layout_group_split: 'Sélectionnez le groupe entier avant de déplacer le cadre.',
  frame_layout_limit: `Déplacez au plus ${memberLimit} objets à la fois, cadres compris.`,
  frame_layout_coordinates: 'Ce déplacement dépasse les limites du tableau.',
};

export type FrameLayoutError = {
  code: keyof typeof errors;
  message: string;
  objectId?: string;
  groupId?: string;
};

type Failure = { ok: false; error: FrameLayoutError };
export type FrameLayoutResult<T> = ({ ok: true } & T) | Failure;
export type FrameLayoutGuard = Point & { parentId: string | null };

export type FrameLayoutUpdate = {
  kind: 'update';
  objectId: string;
  patch: Point;
  expectedFrameLayout: FrameLayoutGuard;
};

type FrameIndex = {
  objects: Map<string, BoardObject>;
  children: Map<string, BoardObject[]>;
};

function failure(code: FrameLayoutError['code'], detail?: Pick<FrameLayoutError, 'objectId' | 'groupId'>): Failure {
  return { ok: false, error: { code, message: errors[code], ...detail } };
}

function frameIndex(objects: readonly BoardObject[]): FrameIndex {
  const indexed = new Map(objects.map(object => [object.id, object]));
  const children = new Map<string, BoardObject[]>();
  for (const object of objects) {
    const parent = object.frameParentId;
    if (parent == null || indexed.get(parent)?.type !== 'frame') continue;
    const siblings = children.get(parent);
    if (siblings) siblings.push(object);
    else children.set(parent, [object]);
  }
  return { objects: indexed, children };
}

function branch(index: FrameIndex, root: BoardObject) {
  const ids = new Set([root.id]);
  const queue = [{ id: root.id, depth: 0 }];
  for (const item of queue) {
    for (const child of index.children.get(item.id) ?? []) {
      if (ids.has(child.id) || item.depth >= depthLimit || ids.size >= memberLimit) return null;
      ids.add(child.id);
      queue.push({ id: child.id, depth: item.depth + 1 });
    }
  }
  return { ids, depth: queue.at(-1)!.depth };
}

function ancestry(index: FrameIndex, object: BoardObject) {
  let root = object;
  let depth = 0;
  while (root.frameParentId != null) {
    const parent = index.objects.get(root.frameParentId);
    if (parent?.type !== 'frame' || ++depth > depthLimit) return null;
    root = parent;
  }
  return { root, depth };
}

export function frameContentSelection(objects: readonly BoardObject[], ids: readonly string[]): BoardObject[] {
  const included = new Set(ids);
  if (!included.size) return [];
  const { children } = frameIndex(objects);
  for (const id of included) {
    for (const child of children.get(id) ?? []) included.add(child.id);
  }
  return objects.filter(object => included.has(object.id));
}

export function frameParentCandidates(objects: readonly BoardObject[], objectId: string): BoardObject[] {
  const index = frameIndex(objects);
  const object = index.objects.get(objectId);
  if (!object) return [];
  const moving = branch(index, object);
  if (!moving) return [];
  const currentRoot = ancestry(index, object)?.root.id;
  const treeSizes = new Map<string, number>();
  return objects.filter(frame => {
    if (frame.type !== 'frame' || frame.gridArea || moving.ids.has(frame.id)) return false;
    if (frame.id === object.frameParentId) return true;
    if (object.locked || frame.locked) return false;
    const target = ancestry(index, frame);
    if (!target || target.depth + 1 + moving.depth > depthLimit) return false;
    if (target.root.id === currentRoot) return true;
    let size = treeSizes.get(target.root.id);
    if (size === undefined) {
      size = branch(index, target.root)?.ids.size ?? Infinity;
      treeSizes.set(target.root.id, size);
    }
    return size + moving.ids.size <= memberLimit;
  });
}

type Placement = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;

function containsPlacement(frame: Placement, box: Placement) {
  return box.x >= frame.x && box.y >= frame.y && box.x + box.w <= frame.x + frame.w && box.y + box.h <= frame.y + frame.h;
}

export function frameDropParent(objects: readonly BoardObject[], object: BoardObject, box: Placement) {
  let parent: BoardObject | undefined;
  for (const candidate of frameParentCandidates(objects, object.id)) {
    if (object.type === 'frame' && candidate.w === box.w && candidate.h === box.h) continue;
    if (!containsPlacement(candidate, box)) continue;
    if (!parent || candidate.w * candidate.h < parent.w * parent.h) parent = candidate;
  }
  return parent;
}

type FrameDropUnit = { members: readonly BoardObject[]; box: Placement };

export function selectionFrameDropParents(objects: readonly BoardObject[], units: readonly FrameDropUnit[]) {
  const index = frameIndex(objects);
  const frames = objects.flatMap(frame => {
    if (frame.type !== 'frame' || frame.gridArea) return [];
    const path = ancestry(index, frame);
    return path ? [{ frame, root: path.root, acceptsChildren: !frame.locked && path.depth < depthLimit }] : [];
  }).sort((a, b) => a.frame.w * a.frame.h - b.frame.w * b.frame.h);
  const rootsByFrame = new Map(frames.map(({ frame, root }) => [frame.id, root]));
  const occupancy = new Map<string, number>();

  function count(root: BoardObject) {
    let size = occupancy.get(root.id);
    if (size === undefined) {
      size = branch(index, root)?.ids.size ?? Infinity;
      occupancy.set(root.id, size);
    }
    return size;
  }

  function adjust(root: BoardObject | undefined, delta: number) {
    if (root) occupancy.set(root.id, count(root) + delta);
  }

  function parentFor({ members, box }: FrameDropUnit, checkCapacity: boolean) {
    return frames.find(({ frame, root, acceptsChildren }) => containsPlacement(frame, box)
      && (acceptsChildren || members.every(member => member.frameParentId === frame.id))
      && (!checkCapacity || count(root) + members.length <= memberLimit));
  }

  // Count every departure before resolving crowded destinations. An exchange between full
  // branches succeeds directly when the first choices already fit as a whole.
  const assignments = units.map(unit => ({ unit, parent: parentFor(unit, false) }));
  for (const { unit, parent } of assignments) {
    for (const member of unit.members) adjust(rootsByFrame.get(member.frameParentId ?? ''), -1);
    adjust(parent?.root, unit.members.length);
  }
  const displaced: typeof assignments = [];
  for (const assignment of [...assignments].reverse()) {
    const root = assignment.parent?.root;
    if (!root || count(root) <= memberLimit
      || assignment.unit.members.every(member => rootsByFrame.get(member.frameParentId ?? '') === root)) continue;
    adjust(root, -assignment.unit.members.length);
    assignment.parent = undefined;
    displaced.push(assignment);
  }
  for (const assignment of displaced.reverse()) {
    assignment.parent = parentFor(assignment.unit, true);
    adjust(assignment.parent?.root, assignment.unit.members.length);
  }

  const parents = new Map<string, string>();
  for (const { unit, parent } of assignments) {
    if (parent) for (const member of unit.members) parents.set(member.id, parent.frame.id);
  }
  return parents;
}

export function frameObjectDropGuard(source: BoardObject, observedRevision: number, frames: readonly BoardObject[]): FrameDropGuard {
  return { observedRevision, w: source.w, h: source.h, rotation: source.rotation ?? 0,
    frames: frames.map(frame => ({ id: frame.id, ...frameLayoutGuard(frame), w: frame.w, h: frame.h, locked: Boolean(frame.locked) })) };
}

export function frameMoveSelection(objects: readonly BoardObject[], selectedIds: readonly string[]): FrameLayoutResult<{
  objects: BoardObject[];
  populated: boolean;
}> {
  const included = new Set(selectedIds);
  if (!included.size) return { ok: true, objects: [], populated: false };
  if (included.size > memberLimit) return failure('frame_layout_limit');
  const index = frameIndex(objects);
  let populated = false;
  // Set iteration also reaches IDs added by a visited frame, without expanding unrelated groups.
  for (const id of included) {
    const object = index.objects.get(id);
    if (!object || (object.frameParentId != null && !ancestry(index, object))) {
      return failure('frame_layout_changed', { objectId: id });
    }
    if (object.locked) return failure('frame_layout_locked', { objectId: id, groupId: object.groupId ?? undefined });
    const children = index.children.get(id);
    if (!children?.length) continue;
    populated = true;
    for (const child of children) {
      included.add(child.id);
      if (included.size > memberLimit) return failure('frame_layout_limit');
    }
  }
  const ordered = objects.filter(object => included.has(object.id));
  if (ordered.length !== included.size) return failure('frame_layout_changed');
  const groups = new Set(ordered.map(object => object.groupId).filter(Boolean));
  if (groups.size) {
    const outside = objects.find(object => !included.has(object.id) && groups.has(object.groupId));
    if (outside?.groupId) return failure('frame_layout_group_split', { objectId: outside.id, groupId: outside.groupId });
  }
  return { ok: true, objects: ordered, populated };
}

// The selection includes every descendant via frameMoveSelection. Only the roots
// receive a new parent and a branch must still fit with one extra level.
export function parentAreaRoots(members: readonly BoardObject[]): BoardObject[] | undefined {
  if (members.length < 2 || members.length >= memberLimit) return;
  const index = frameIndex(members);
  if (index.objects.size !== members.length) return;
  const roots: BoardObject[] = [];
  for (const object of members) {
    if (object.locked || object.rotationActive || object.gridArea) return;
    if (object.frameParentId != null) {
      const current = ancestry(index, object);
      if (!current || current.depth >= depthLimit) return;
      continue;
    }
    if (!['frame', 'sticky', 'text', 'rect', 'ellipse', 'image'].includes(object.type)
      || object.groupId != null || object.fromId != null || object.toId != null || Object.hasOwn(object, 'mindMapParentId')
      || object.opacity === 0 || object.w <= 0 || object.h <= 0) return;
    roots.push(object);
  }
  return roots.length >= 2 ? roots : undefined;
}

export type AreaMember = Pick<BoardObject, 'id' | 'type' | 'x' | 'y' | 'w' | 'h' | 'frameParentId'>;

export function sameAreaMembers(expected: readonly AreaMember[], current: readonly AreaMember[] | undefined) {
  if (!Array.isArray(current) || expected.length !== current.length) return false;
  const byId = new Map(current.map(member => [member?.id, member]));
  return expected.every(before => {
    const member = byId.get(before.id);
    return member?.type === before.type && (member.frameParentId ?? null) === (before.frameParentId ?? null)
      && member.x === before.x && member.y === before.y && member.w === before.w && member.h === before.h;
  });
}

export function frameLayoutGuard(object: Pick<BoardObject, 'x' | 'y' | 'frameParentId'>): FrameLayoutGuard {
  return { x: object.x, y: object.y, parentId: object.frameParentId ?? null };
}

export function frameTranslation(selection: readonly BoardObject[], delta: Point): FrameLayoutResult<{
  operations: FrameLayoutUpdate[];
  inverse: FrameLayoutUpdate[];
}> {
  if (!Number.isFinite(delta.x) || !Number.isFinite(delta.y)) return failure('frame_layout_coordinates');
  if (selection.length > memberLimit) return failure('frame_layout_limit');
  const operations: FrameLayoutUpdate[] = [];
  const inverse: FrameLayoutUpdate[] = [];
  if (!delta.x && !delta.y) return { ok: true, operations, inverse };
  const ids = new Set<string>();
  for (const object of selection) {
    if (ids.has(object.id)) return failure('frame_layout_changed', { objectId: object.id });
    if (object.locked) return failure('frame_layout_locked', { objectId: object.id, groupId: object.groupId ?? undefined });
    ids.add(object.id);
    const x = object.x + delta.x;
    const y = object.y + delta.y;
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > coordinateLimit || Math.abs(y) > coordinateLimit) {
      return failure('frame_layout_coordinates', { objectId: object.id });
    }
    const before = frameLayoutGuard(object);
    operations.push({ kind: 'update', objectId: object.id, patch: { x, y }, expectedFrameLayout: before });
    inverse.push({ kind: 'update', objectId: object.id, patch: { x: before.x, y: before.y },
      expectedFrameLayout: { x, y, parentId: before.parentId } });
  }
  return { ok: true, operations, inverse };
}
