import { isConnectionLine } from './connection-line.ts';
import type { BoardObject, Point } from './model';
import { defaultMindMapBranchStyle, mindMapBranchStyle } from '../server/mind-map-branch-style.mjs';

export type MindMapNode = BoardObject & { type: 'rect'; mindMapParentId: string | null };
export type MindMapRelation = 'child' | 'sibling';

const nodeWidth = 176;
const nodeHeight = 56;
const columnGap = 68;
const rowGap = 24;
const coordinateLimit = 1e8;
const branchColor = defaultMindMapBranchStyle.stroke;

export function isMindMapNode(object?: BoardObject): object is MindMapNode {
  return object?.type === 'rect' && object.mindMapParentId !== undefined;
}

function coordinate(value: number) {
  return Math.min(coordinateLimit, Math.max(-coordinateLimit, value));
}

export function createMindMapNode(id: string, x: number, y: number, parentId: string | null): MindMapNode {
  return { id, type: 'rect', mindMapParentId: parentId, x, y, w: nodeWidth, h: nodeHeight,
    shape: 'rounded-rectangle', fill: parentId === null ? '#dff8f5' : '#fff', stroke: branchColor, strokeWidth: 1.5, text: '' };
}

export function createMindMapRoot(id: string, point: Point): MindMapNode {
  return createMindMapNode(id, coordinate(point.x - nodeWidth / 2), coordinate(point.y - nodeHeight / 2), null);
}

export function createMindMapBranch(id: string, objects: readonly BoardObject[], selectedId: string, relation: MindMapRelation): MindMapNode | null {
  const selected = objects.find(object => object.id === selectedId);
  if (!isMindMapNode(selected)) return null;
  const parent = relation === 'child' ? selected : objects.find(object => object.id === selected.mindMapParentId);
  if (!isMindMapNode(parent)) return null;
  const right = parent.x + parent.w + columnGap;
  const x = right <= coordinateLimit ? right : parent.x - columnGap - nodeWidth;
  const siblings = objects.filter(object => isMindMapNode(object) && object.mindMapParentId === parent.id
    && object.x <= x + nodeWidth + rowGap && object.x + object.w + rowGap >= x).sort((first, second) => first.y - second.y);
  let y = coordinate(parent.y + (parent.h - nodeHeight) / 2);
  for (const sibling of siblings) {
    if (y + nodeHeight + rowGap <= sibling.y) break;
    if (y < sibling.y + sibling.h + rowGap) y = sibling.y + sibling.h + rowGap;
  }
  return y <= coordinateLimit ? createMindMapNode(id, x, y, parent.id) : null;
}

export function deriveMindMapBranches(objects: readonly BoardObject[]): BoardObject[] {
  const branches: BoardObject[] = [];
  let indexed: Map<string, BoardObject> | undefined;
  for (const child of objects) {
    if (!isMindMapNode(child) || child.mindMapParentId === null) continue;
    indexed ??= new Map(objects.map(object => [object.id, object]));
    const parent = indexed.get(child.mindMapParentId);
    if (!isMindMapNode(parent)) continue;
    branches.push({ id: `mind-map-branch:${child.id}`, type: 'line', x: 0, y: 0, w: 0, h: 0,
      fromId: parent.id, toId: child.id, ...mindMapBranchStyle(child) });
  }
  return branches;
}

function mindMapChildren(objects: readonly BoardObject[]) {
  const children = new Map<string, string[]>();
  for (const object of objects) {
    if (!isMindMapNode(object) || object.mindMapParentId === null) continue;
    const siblings = children.get(object.mindMapParentId);
    if (siblings) siblings.push(object.id);
    else children.set(object.mindMapParentId, [object.id]);
  }
  return children;
}

function descendantIds(children: Map<string, string[]>, roots: Iterable<string>) {
  const descendants = new Set<string>();
  const pending: string[] = [];
  for (const root of roots) for (const child of children.get(root) ?? []) pending.push(child);
  while (pending.length) {
    const id = pending.pop()!;
    if (descendants.has(id)) continue;
    descendants.add(id);
    for (const child of children.get(id) ?? []) pending.push(child);
  }
  return descendants;
}

export function mindMapDescendantCount(objects: readonly BoardObject[], root: string) {
  const descendants = descendantIds(mindMapChildren(objects), [root]);
  descendants.delete(root);
  return descendants.size;
}

const noHiddenObjects: ReadonlySet<string> = new Set();

export function projectMindMapView(objects: BoardObject[], collapsed: ReadonlySet<string>) {
  if (!collapsed.size) return { objects, collapsed, hidden: noHiddenObjects };
  const children = mindMapChildren(objects);
  const existing = new Set(objects.filter(object => isMindMapNode(object)
    && collapsed.has(object.id) && children.has(object.id)).map(object => object.id));
  if (!existing.size) return { objects, collapsed: existing, hidden: noHiddenObjects };

  const hiddenNodes = descendantIds(children, existing);
  const hidden = new Set(hiddenNodes);
  const visible = objects.filter(object => {
    if (hiddenNodes.has(object.id)) return false;
    if (isConnectionLine(object) && ((object.fromId && hiddenNodes.has(object.fromId))
      || (object.toId && hiddenNodes.has(object.toId)))) {
      hidden.add(object.id);
      return false;
    }
    return true;
  });
  return { objects: visible, collapsed: existing.size === collapsed.size ? collapsed : existing, hidden };
}

export function mindMapAncestors(object: BoardObject, find: (id: string) => BoardObject | undefined) {
  const targets = isConnectionLine(object)
    ? [object.fromId && find(object.fromId), object.toId && find(object.toId)]
    : [object];
  const ancestors = new Set<string>();
  for (const target of targets) {
    let node = target || undefined;
    while (isMindMapNode(node) && node.mindMapParentId !== null) {
      const parent = find(node.mindMapParentId);
      if (!isMindMapNode(parent) || ancestors.has(parent.id)) break;
      ancestors.add(parent.id);
      node = parent;
    }
  }
  return ancestors;
}
