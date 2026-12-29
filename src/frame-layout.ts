import type { BoardObject, FrameDropGuard, Point } from './model';
import { frameBox, newFrameTitleBottom, titledFrameBox } from '../server/frame-appearance.mjs';
import { isPlanner, isPlannerColumn, plannersOf } from '../server/planner.mjs';
import { outlineObjectKinds } from '../server/outline-step-kinds.mjs';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';
import { isMindMapNode, mindMapsOf } from './mind-map.ts';
import { insideGrid } from '../server/grid-area-layout.mjs';
import { fitsGridBlock, gridAbove, lineUnderNotes, othersOf, overGrid, placeInGrid } from './grid-others.ts';
import { tableContents } from './table-contents.ts';
import { t } from './i18n/text.ts';

const depthLimit = 12;
const memberLimit = 200;
/** Limite d’une zone et d’un lot de zone quand le serveur annonce `areaBatches`. */
export const areaMemberLimit = 600;
const coordinateLimit = 1e8;

const errors = {
  frame_layout_changed: t('La sélection a changé. Sélectionnez de nouveau les objets à déplacer.'),
  frame_layout_locked: t('Déverrouillez la zone et les objets concernés avant le déplacement.'),
  frame_layout_group_split: t('Sélectionnez le groupe entier avant de déplacer la zone.'),
  frame_layout_limit: (limit: number) => t('Déplacez au plus {limit} objets à la fois, zones comprises.', { limit }),
  frame_layout_coordinates: t('Ce déplacement dépasse les limites du tableau.'),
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

function failure(code: FrameLayoutError['code'], detail?: Pick<FrameLayoutError, 'objectId' | 'groupId'>, limit = memberLimit): Failure {
  const text = errors[code];
  return { ok: false, error: { code, message: typeof text === 'string' ? text : text(limit), ...detail } };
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

function branch(index: FrameIndex, root: BoardObject, limit = memberLimit) {
  const ids = new Set([root.id]);
  const queue = [{ id: root.id, depth: 0 }];
  for (const item of queue) {
    for (const child of index.children.get(item.id) ?? []) {
      if (ids.has(child.id) || item.depth >= depthLimit || ids.size >= limit) return null;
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

export function isTiedLine(object: BoardObject) {
  return (object.type === 'connector' || object.type === 'line') && Boolean(object.fromId && object.toId);
}

/** `held` : grilles posées dans une zone choisie, qui comptent dans son contenu. */
export function frameContentSelection(objects: readonly BoardObject[], ids: readonly string[], held: readonly string[] = []): BoardObject[] {
  const included = new Set([...ids, ...held]);
  if (!included.size) return [];
  const { children } = frameIndex(objects);
  const content = new Set<string>(held);
  for (const id of included) {
    for (const child of children.get(id) ?? []) {
      included.add(child.id);
      content.add(child.id);
    }
  }
  // Une carte mentale reste entière, même si un de ses nœuds est resté sans zone.
  if (objects.some(object => content.has(object.id) && isMindMapNode(object))) for (const map of mindMapsOf(objects)) {
    if (map.some(({ id }) => content.has(id))) for (const { id, frameParentId } of map) if (frameParentId == null) { included.add(id); content.add(id); }
  }
  // Une ligne tenue par deux objets de la zone n’a pas de zone parente, mais elle en fait partie pour le lecteur.
  if (content.size) for (const object of objects) {
    if (object.frameParentId == null && isTiedLine(object) && content.has(object.fromId!) && content.has(object.toId!)) included.add(object.id);
  }
  return objects.filter(object => included.has(object.id));
}

/**
 * Zone libre qui tient chaque grille : la plus petite qui l’entoure. Dupliquée, une zone recouvre l’originale à la même taille :
 * chacune tient sa grille au même endroit, et c’est ce qui les départage. Une grille déplacée depuis suit la zone qui la précède
 * de plus près, posée avec elle.
 */
function gridHolders(objects: readonly BoardObject[], grids: readonly BoardObject[], frames: readonly BoardObject[]) {
  const holders = new Map<string, BoardObject>();
  if (!grids.length) return holders;
  const choices = grids.map(grid => {
    const around = frames.filter(frame => containsPlacement(frame, grid));
    const smallest = Math.min(...around.map(surfaceOf));
    return around.filter(frame => surfaceOf(frame) === smallest)
      .map(frame => ({ frame, spot: [frame.w, frame.h, (grid.x - frame.x).toFixed(2), (grid.y - frame.y).toFixed(2)].join(' ') }));
  });
  const shared = new Map<string, number>();
  for (const { spot } of choices.flat()) shared.set(spot, (shared.get(spot) ?? 0) + 1);
  const order = new Map(objects.map((object, index) => [object, index]));
  for (const [index, grid] of grids.entries()) {
    const most = Math.max(...choices[index].map(({ spot }) => shared.get(spot)!));
    const twins = choices[index].flatMap(({ frame, spot }) => shared.get(spot) === most ? [frame] : []);
    const holder = twins.filter(frame => order.get(frame)! < order.get(grid)!).at(-1) ?? twins[0];
    if (holder) holders.set(grid.id, holder);
  }
  return holders;
}

/**
 * Ce qui part avec des zones copiées, coupées ou supprimées : leur contenu, et les grilles posées dedans avec leurs post-it. Les zones libres
 * viennent en tête, comme elles se dessinent : une grille plus ancienne que sa zone suivrait sinon l’originale, et non la copie.
 */
export function areaContentSelection(objects: readonly BoardObject[], ids: readonly string[]): BoardObject[] {
  const content = frameContentSelection(objects, ids);
  const held = new Set(content);
  const free = objects.filter(object => object.type === 'frame' && !object.gridArea);
  if (!free.some(frame => held.has(frame))) return content;
  const holders = gridHolders(objects, objects.filter(object => object.gridArea), free);
  const grids = [...holders].flatMap(([id, frame]) => held.has(frame) ? [id] : []);
  if (!grids.length) return content;
  const selection = frameContentSelection(objects, ids, grids);
  const isFree = (object: BoardObject) => object.type === 'frame' && !object.gridArea;
  return [...selection.filter(isFree), ...selection.filter(object => !isFree(object))];
}

export function frameParentCandidates(objects: readonly BoardObject[], objectId: string, limit = memberLimit): BoardObject[] {
  const index = frameIndex(objects);
  const object = index.objects.get(objectId);
  if (!object) return [];
  const moving = branch(index, object, limit);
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
      size = branch(index, target.root, limit)?.ids.size ?? Infinity;
      treeSizes.set(target.root.id, size);
    }
    return size + moving.ids.size <= limit;
  });
}

type Placement = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;

function containsPlacement(frame: Placement, box: Placement) {
  return box.x >= frame.x && box.y >= frame.y && box.x + box.w <= frame.x + frame.w && box.y + box.h <= frame.y + frame.h;
}

export function frameDropParent(objects: readonly BoardObject[], object: BoardObject, box: Placement, limit = memberLimit) {
  let parent: BoardObject | undefined;
  for (const candidate of frameParentCandidates(objects, object.id, limit)) {
    if (object.type === 'frame' && candidate.w === box.w && candidate.h === box.h) continue;
    if (!containsPlacement(candidate, box)) continue;
    if (!parent || candidate.w * candidate.h < parent.w * parent.h) parent = candidate;
  }
  return parent;
}

type FrameDropUnit = { members: readonly BoardObject[]; box: Placement };

export function selectionFrameDropParents(objects: readonly BoardObject[], units: readonly FrameDropUnit[], limit = memberLimit) {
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
      size = branch(index, root, limit)?.ids.size ?? Infinity;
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
      && (!checkCapacity || count(root) + members.length <= limit));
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
    if (!root || count(root) <= limit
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

/** Une liaison attachée à ses deux bouts les suit : elle n’entre dans aucune zone. */
export const areaContents = (members: BoardObject[]) => members.filter(object => !isTiedLine(object));

const firstAreaTypes: ReadonlySet<string> = new Set(['frame', 'sticky', 'text', 'rect', 'ellipse', 'image']);

// The selection includes every descendant via frameMoveSelection. Only the roots
// receive a new parent and a branch must still fit with one extra level.
/** `everyObject` : le service réunit aussi les groupes entiers et les autres objets posés sur le tableau. */
export function parentAreaRoots(members: readonly BoardObject[], everyObject = false): BoardObject[] | undefined {
  if (members.length < 2 || members.length >= memberLimit) return;
  const index = frameIndex(members);
  if (index.objects.size !== members.length) return;
  const roots: BoardObject[] = [];
  for (const object of members) {
    if (object.locked || object.rotationActive || object.turned || object.gridArea) return;
    // Une zone qui tient déjà la sélection n’en fait pas partie : ses objets deviennent les racines de la nouvelle.
    let depth = 0;
    for (let parent = index.objects.get(object.frameParentId ?? ''); parent; parent = index.objects.get(parent.frameParentId ?? '')) {
      if (parent.type !== 'frame' || ++depth >= depthLimit) return;
    }
    if (depth) continue;
    if (!(firstAreaTypes.has(object.type) || (everyObject && outlineObjectKinds.has(object.type)))
      || (object.groupId != null && !everyObject) || object.fromId != null || object.toId != null || Object.hasOwn(object, 'mindMapParentId')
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

export type AreaSceneOptions = {
  /** Encombrement visible d’un objet ; par défaut, sa géométrie inclinée. */
  box?: (object: BoardObject) => Placement;
  /** Objets qui gardent leur place, comme les copies liées. */
  fixed?: (object: BoardObject) => boolean;
  /** Une zone en grille posée dans une zone libre la suit, sans lui être rattachée ; dépend du serveur. */
  /** `alone` : sauf les colonnes d’un planificateur, qu’un visiteur ne déplace pas. */
  carryGrids?: boolean | 'alone';
  /** Une grille garde sous ses post-it les objets qu’on y lâche ; dépend du serveur. */
  gridOthers?: boolean;
  /** Une grille garde aussi sous ses post-it une zone libre et une carte mentale ; dépend du serveur. */
  gridBlocks?: boolean;
  /** Une zone emporte son contenu verrouillé, et prend celui qu’elle recouvre en s’agrandissant ; dépend du serveur. */
  lockedContent?: boolean;
  /** Un tableau emporte aussi les objets verrouillés posés dessus ; dépend du serveur. */
  tableContent?: boolean;
  /** Une zone neuve prend aussi les objets verrouillés que la personne a choisis ; dépend du serveur. */
  lockedPicks?: boolean;
  limit?: number;
};

/** Un objet seul, un groupe entier ou une carte mentale entière : une zone le prend d’un bloc ou pas du tout. */
export type AreaUnit = {
  objects: BoardObject[];
  /** Objets qui changent de zone ; les lignes tenues aux deux bouts suivent sans être rattachées. */
  members: BoardObject[];
  frames: BoardObject[];
  box?: Placement;
  /** `undefined` quand les membres n’ont pas la même zone. */
  parentId?: string | null;
  locked: boolean;
  eligible: boolean;
  /** Verrouillé, mais prêt à entrer dans une zone qui s’agrandit ou à quitter celle qui se réduit. */
  covered: boolean;
  /** Carte mentale : ses branches se déplacent une à une, chacune avec son groupe. */
  pieces?: Map<string, BoardObject[]>;
};

export type AreaScene = FrameIndex & { box: (object: BoardObject) => Placement; units: AreaUnit[]; unitOf: Map<string, AreaUnit>; frames: BoardObject[]; grids: BoardObject[];
  gridHolders: Map<string, BoardObject>;
  /** Grilles où lâcher autre chose qu’un post-it, de la plus petite à la plus grande. */
  gridTargets: BoardObject[]; lockedContent: boolean; tableContent: boolean; lockedPicks: boolean; gridBlocks: boolean; limit: number };
export type AreaDrag = {
  scene: AreaScene;
  /** Tout ce qui se déplace, dans l’ordre du tableau. */
  objects: BoardObject[];
  populated: boolean;
  /** Objets déjà posés dans une zone déplacée, sans lui être rattachés. */
  picked: Map<string, string>;
  /** Tableau qui emporte chaque objet posé dessus, sans qu’il ait été choisi. */
  carried: Map<AreaUnit, string>;
  roots: AreaUnit[];
  moving: Set<string>;
};
export type AreaDrop = {
  /** Nouvelle zone de chaque objet qui en change. */
  parents: Map<string, string | null>;
  targetIds: Set<string>;
  takenIds: Set<string>;
  /** Place des objets lâchés dans une grille : sous ses post-it, entre ses bords. */
  places?: Map<string, Point>;
  /** Vrai quand un objet plus large que la grille reste sur le tableau. */
  wide?: boolean;
  /** Vrai quand des objets restent dehors parce que la zone est pleine. */
  crowded: boolean;
};

function united(boxes: readonly Placement[]): Placement | undefined {
  if (!boxes.length) return undefined;
  const x = Math.min(...boxes.map(box => box.x));
  const y = Math.min(...boxes.map(box => box.y));
  return { x, y, w: Math.max(...boxes.map(box => box.x + box.w)) - x, h: Math.max(...boxes.map(box => box.y + box.h)) - y };
}

const surfaceOf = (box: Placement) => box.w * box.h;

/** Réunit les groupes que les branches d’une carte mentale relient. */
function joinedMaps(objects: readonly BoardObject[], sources: BoardObject[][]): { source: BoardObject[]; pieces?: Map<string, BoardObject[]> }[] {
  const maps = mindMapsOf(objects);
  if (!maps.length) return sources.map(source => ({ source }));
  const pieces = new Map(sources.flatMap(source => source.map(object => [object.id, source] as const)));
  const joined = new Map(sources.map(source => [source, new Set([source])]));
  for (const map of maps) {
    const whole = joined.get(pieces.get(map[0].id)!)!;
    for (const { id } of map) {
      const other = joined.get(pieces.get(id)!)!;
      if (other !== whole) for (const source of other) { whole.add(source); joined.set(source, whole); }
    }
  }
  const nodes = new Set<BoardObject>(maps.flat());
  return [...new Set(joined.values())].map(whole => {
    const source = [...whole].flat();
    return source.some(object => nodes.has(object)) ? { source, pieces } : { source };
  });
}

/** Relevé du tableau au début d’un geste de zone. */
export function areaScene(objects: readonly BoardObject[], { box = rotatedShapeBounds, fixed = () => false, carryGrids = false, gridOthers = false, lockedContent = false, tableContent = false, lockedPicks = false, gridBlocks = false, limit = areaMemberLimit }: AreaSceneOptions = {}): AreaScene {
  const index = frameIndex(objects);
  const groups = new Map<string, BoardObject[]>();
  const sources: BoardObject[][] = [];
  for (const object of objects) {
    const group = object.groupId ? groups.get(object.groupId) : undefined;
    if (group) {
      group.push(object);
      continue;
    }
    const source = [object];
    sources.push(source);
    if (object.groupId) groups.set(object.groupId, source);
  }
  const unitOf = new Map<string, AreaUnit>();
  const units = joinedMaps(objects, sources).map(({ source, pieces }) => {
    const members = source.filter(object => !isTiedLine(object));
    // Un nœud ajouté dans une zone verrouillée ou pleine reste sans zone : sa carte appartient toujours à celle des autres.
    const parentId = (pieces && members.find(object => object.frameParentId != null) || members[0])?.frameParentId ?? null;
    const sameParent = members.every(object => (object.frameParentId ?? null) === parentId || pieces && object.frameParentId == null);
    const parent = sameParent && parentId !== null ? index.objects.get(parentId) : undefined;
    const locked = source.some(object => object.locked);
    const placed = members.length > 0 && (!parent?.gridArea || gridOthers && fitsGridBlock(members, gridBlocks))
      && !members.some(object => object.gridArea || fixed(object));
    const unit: AreaUnit = { objects: source, ...(pieces && { pieces }), members, frames: members.filter(object => object.type === 'frame'), locked,
      parentId: sameParent ? parentId : undefined,
      eligible: !locked && placed, covered: lockedContent && locked && placed && !parent?.gridArea };
    if (unit.eligible || unit.covered) unit.box = united(members.map(member => box(member)));
    for (const object of source) unitOf.set(object.id, unit);
    return unit;
  });
  const frames = objects.filter(object => object.type === 'frame' && !object.gridArea && !object.locked)
    .sort((a, b) => surfaceOf(a) - surfaceOf(b));
  const settled = (object: BoardObject) => !object.locked && !fixed(object);
  // Contenu des zones posées sous les post-it compris : tout glisse du même pas, ou rien.
  const still = (object: BoardObject, depth = 0): boolean => settled(object)
    && (object.type !== 'frame' || depth > depthLimit || (index.children.get(object.id) ?? []).every(child => still(child, depth + 1)));
  const grids = carryGrids ? objects.filter(object => object.gridArea && !(carryGrids === 'alone' && isPlannerColumn(object)) && still(object)) : [];
  const gridTargets = gridOthers ? objects.filter(object => object.gridArea && !fixed(object)).sort((a, b) => surfaceOf(a) - surfaceOf(b)) : [];
  return { ...index, box, units, unitOf, frames, grids, gridHolders: gridHolders(objects, grids, frames), gridTargets, lockedContent, tableContent, lockedPicks, gridBlocks, limit };
}

/** Zone qui tient un objet, ou celle où une grille est posée. */
const heldBy = (scene: AreaScene, id: string) => scene.objects.get(id)?.frameParentId ?? scene.gridHolders.get(id)?.id;

/** Ce qui entre dans une grille : tout, sauf une zone qui porte elle-même une grille, que rien n’y rattacherait. */
function entersGrids(scene: AreaScene, unit: AreaUnit) {
  if (!fitsGridBlock(unit.members, scene.gridBlocks)) return false;
  if (!unit.frames.length) return true;
  const frames = new Set(unit.frames.map(({ id }) => id));
  return ![...scene.gridHolders.keys()].some(grid => {
    let holder = heldBy(scene, grid);
    for (let depth = 0; holder && depth < depthLimit; depth += 1, holder = heldBy(scene, holder)) if (frames.has(holder)) return true;
    return false;
  });
}

/** Rattachements en cours d’essai, par-dessus ceux du tableau. */
function areaLayout(scene: AreaScene, created?: BoardObject) {
  const parents = new Map<string, string | null>();
  const branches = new Map<string, string[]>();
  let sizes = new Map<string, number>();
  let crowded = false;

  const childrenOf = (id: string) => branches.get(id) ?? (scene.children.get(id) ?? []).map(child => child.id);
  const objectOf = (id: string) => created?.id === id ? created : scene.objects.get(id);

  function parentOf(id: string) {
    const parent = parents.get(id);
    return parent === undefined ? objectOf(id)?.frameParentId ?? null : parent;
  }

  function rootOf(id: string) {
    let depth = 0;
    let root = id;
    for (let parent = parentOf(id); parent !== null; parent = parentOf(parent)) {
      if (++depth > depthLimit || !objectOf(parent)) return undefined;
      root = parent;
    }
    return { id: root, depth };
  }

  function contentOf(id: string) {
    const seen = new Set([id]);
    const queue = [{ id, depth: 0 }];
    for (const item of queue) for (const child of childrenOf(item.id)) {
      if (seen.has(child)) continue;
      seen.add(child);
      queue.push({ id: child, depth: item.depth + 1 });
    }
    return { size: seen.size, depth: queue.at(-1)!.depth };
  }

  function sizeOf(id: string) {
    let size = sizes.get(id);
    if (size === undefined) sizes.set(id, size = contentOf(id).size);
    return size;
  }

  function isWithin(id: string, ancestorId: string) {
    for (let step = 0, item: string | null = id; item !== null && step <= depthLimit; step += 1, item = parentOf(item)) {
      if (item === ancestorId) return true;
    }
    return false;
  }

  /** Vrai pour une carte mentale déjà dans cette zone, même si un de ses nœuds est resté sans zone. */
  const holdsMap = ({ members, pieces }: AreaUnit, frameId: string) => Boolean(pieces) && members.some(member => parentOf(member.id) === frameId)
    && members.every(member => [frameId, null].includes(parentOf(member.id)));

  function attach(unit: AreaUnit, parentId: string | null) {
    const { members, frames } = unit;
    // Une zone verrouillée ou pleine garde la carte sans prendre le nœud qui lui manque.
    if (parentId !== null && holdsMap(unit, parentId) && !fits(unit, objectOf(parentId)!)) return;
    for (const member of members) {
      const previous = parentOf(member.id);
      if (previous === parentId) continue;
      const before = previous === null || frames.length ? undefined : rootOf(member.id);
      if (previous !== null) branches.set(previous, childrenOf(previous).filter(id => id !== member.id));
      if (parentId !== null) branches.set(parentId, [...childrenOf(parentId), member.id]);
      parents.set(member.id, parentId);
      if (frames.length) continue;
      if (before && sizes.has(before.id)) sizes.set(before.id, sizes.get(before.id)! - 1);
      const after = parentId === null ? undefined : rootOf(parentId);
      if (after && sizes.has(after.id)) sizes.set(after.id, sizes.get(after.id)! + 1);
    }
    if (frames.length) sizes = new Map();
  }

  function accepts(unit: AreaUnit, frame: BoardObject) {
    if (unit.members.every(member => parentOf(member.id) === frame.id) || holdsMap(unit, frame.id) || fits(unit, frame)) return true;
    crowded ||= isFull(unit, frame);
    return false;
  }

  function enters(unit: AreaUnit, frame: BoardObject) {
    // Une zone qui porte une grille n’entre pas non plus par une zone que tient une autre grille.
    if (unit.frames.length && scene.gridBlocks && gridAbove(frame.id, objectOf) && !entersGrids(scene, unit)) return false;
    if (frame.locked || unit.frames.some(member => isWithin(frame.id, member.id))) return false;
    const destination = rootOf(frame.id);
    if (!destination) return false;
    if (unit.frames.some(member => destination.depth + 1 + contentOf(member.id).depth > depthLimit) || destination.depth + 1 > depthLimit) return false;
    return true;
  }

  function isFull(unit: AreaUnit, frame: BoardObject) {
    const destination = enters(unit, frame) ? rootOf(frame.id) : undefined;
    if (!destination) return false;
    let added = 0;
    for (const member of unit.members) if (rootOf(member.id)?.id !== destination.id) added += member.type === 'frame' ? sizeOf(member.id) : 1;
    return added > 0 && sizeOf(destination.id) + added > scene.limit;
  }

  const fits = (unit: AreaUnit, frame: BoardObject) => enters(unit, frame) && !isFull(unit, frame);
  const isWhole = (unit: AreaUnit, frameId: string) => unit.members.every(member => parentOf(member.id) === frameId);

  return { parents, parentOf, isWithin, attach, accepts, isWhole, objectOf, isCrowded: () => crowded };
}

type AreaLayout = ReturnType<typeof areaLayout>;

function holdsUnit(frame: Placement, unit: AreaUnit, box: Placement) {
  return containsPlacement(frame, box) && !unit.frames.some(member => member.w === frame.w && member.h === frame.h);
}

/** Une zone placée, agrandie ou créée prend les objets libres qu’elle contient, sauf ceux d’une zone plus petite. */
function takeCovered(scene: AreaScene, layout: AreaLayout, placed: ReadonlyMap<string, Placement>, still: (unit: AreaUnit) => boolean, budget: number, takesLocked = false) {
  const taken = new Map<string, string>();
  let full = false;
  if (!placed.size) return { taken, full };
  const areas = [...placed.values()];
  const met = new Set(placed.keys());
  const units = scene.units.filter(unit => (unit.eligible || takesLocked && unit.covered) && unit.parentId !== undefined && unit.box && still(unit)
    && areas.some(area => holdsUnit(area, unit, unit.box!)));
  // Les zones d’abord, de la plus grande à la plus petite : leur contenu libre entre ensuite avec elles.
  const rank = (unit: AreaUnit) => unit.frames.length ? surfaceOf(unit.box!) : -1;
  units.sort((a, b) => rank(b) - rank(a));
  const frames = [...placed].map(([id, box]) => ({ id, box }))
    .concat(scene.frames.filter(frame => !placed.has(frame.id)).map(frame => ({ id: frame.id, box: frame })))
    .sort((a, b) => surfaceOf(a.box) - surfaceOf(b.box));
  for (const unit of units) {
    const nearest = frames.find(({ id, box }) => !unit.members.some(member => member.id === id) && holdsUnit(box, unit, unit.box!));
    if (!nearest || !met.has(nearest.id) || layout.isWhole(unit, nearest.id)) continue;
    if (unit.parentId != null && !layout.isWithin(nearest.id, unit.parentId)) continue;
    const frame = layout.objectOf(nearest.id)!;
    if (budget < unit.members.length || !layout.accepts(unit, frame)) {
      full ||= budget < unit.members.length;
      continue;
    }
    budget -= unit.members.length;
    layout.attach(unit, nearest.id);
    for (const member of unit.members) {
      taken.set(member.id, nearest.id);
      if (member.type === 'frame') met.add(member.id);
    }
  }
  return { taken, full };
}

/**
 * Réunit ce que le geste emporte : la sélection, le contenu des zones, leurs groupes et les objets libres posés dessus. `known` : ce que le
 * même geste emportait au départ ; un objet libre posé depuis à l’ancienne place d’une zone y reste.
 */
export function prepareAreaDrag(scene: AreaScene, ids: readonly string[], known?: ReadonlySet<string>): FrameLayoutResult<{ drag: AreaDrag }> {
  const moving = new Set<string>();
  const picked = new Map<string, string>();
  const carried: AreaDrag['carried'] = new Map();
  let locked: BoardObject | undefined;
  let populated = false;
  const lockedFailure = (object: BoardObject) => failure('frame_layout_locked', { objectId: object.id, groupId: object.groupId ?? undefined });
  const add = (unit: AreaUnit) => { for (const object of unit.objects) moving.add(object.id); };
  for (const id of ids) {
    const unit = scene.unitOf.get(id);
    if (!unit) return failure('frame_layout_changed', { objectId: id });
    // Une branche se déplace sans le reste de sa carte.
    const piece = unit.pieces?.get(id) ?? unit.objects;
    if (piece.some(object => object.locked)) locked ??= scene.objects.get(id);
    else for (const object of piece) moving.add(object.id);
  }
  if (!moving.size && locked) return lockedFailure(locked);
  const layout = areaLayout(scene);
  const inMovingGrid = ({ parentId }: AreaUnit) => {
    const parent = parentId ? scene.objects.get(parentId) : undefined;
    const grid = parent?.gridArea ? parent : parent && gridAbove(parent.id, id => scene.objects.get(id));
    return Boolean(grid && moving.has(grid.id));
  };
  // Le parcours atteint aussi les zones ajoutées en route.
  for (const id of moving) {
    const frame = scene.objects.get(id)!;
    if (moving.size > scene.limit) return failure('frame_layout_limit', undefined, scene.limit);
    if (frame.type === 'table') for (const unit of tableContents(scene).get(id) ?? []) {
      if (unit.objects.some(object => moving.has(object.id) || known && !known.has(object.id)) || unit.locked && !scene.tableContent) continue;
      carried.set(unit, id);
      add(unit);
    }
    if (frame.type !== 'frame') continue;
    for (const child of scene.children.get(id) ?? []) {
      populated = true;
      const unit = scene.unitOf.get(child.id)!;
      // Une carte répartie entre plusieurs zones n’en suit aucune en entier.
      const objects = unit.parentId === undefined && unit.pieces?.get(child.id) || unit.objects;
      // Un groupe verrouillé qui dépasse de la zone retiendrait ses autres objets.
      if (objects.some(object => object.locked) && !(scene.lockedContent && objects.every(object => object.frameParentId === id || unit.pieces && !object.locked))) return lockedFailure(child);
      for (const object of objects) moving.add(object.id);
    }
    if (frame.gridArea) continue;
    for (const unit of scene.units) {
      if (!unit.eligible || unit.parentId === undefined || layout.isWhole(unit, id)
        // Une grille déjà du voyage garde ce qu’elle tient : le serveur n’en admet que le déplacement.
        || inMovingGrid(unit) || !holdsUnit(frame, unit, unit.box!)
        || unit.members.some(member => member.id === id || known && !known.has(member.id))) continue;
      const nearest = scene.frames.find(area => !unit.members.includes(area) && holdsUnit(area, unit, unit.box!));
      if (nearest !== frame || unit.parentId !== null && !layout.isWithin(id, unit.parentId)) continue;
      if (!unit.objects.every(object => moving.has(object.id)) && moving.size + unit.objects.length > scene.limit || !layout.accepts(unit, frame)) continue;
      layout.attach(unit, id);
      for (const member of unit.members) picked.set(member.id, id);
      add(unit);
      populated = true;
    }
    // Un planificateur part entier ou pas du tout : une colonne retenue par un verrou en sortirait.
    if (isPlanner(frame)) {
      const planner = plannersOf([...scene.objects.values()].filter(object => object.type === 'frame')).find(({ zone }) => zone.id === id);
      const held = planner?.columns.find(column => !scene.grids.some(grid => grid.id === column.id));
      if (held) return lockedFailure((scene.children.get(held.id) ?? []).find(child => child.locked) ?? scene.objects.get(held.id)!);
    }
    for (const grid of scene.grids) {
      if (moving.has(grid.id) || known && !known.has(grid.id) || scene.gridHolders.get(grid.id) !== frame) continue;
      // La grille reste d’un seul tenant : ses post-it entrent avec elle, puis le parcours continue sur elle.
      for (const object of [grid, ...scene.children.get(grid.id) ?? []]) add(scene.unitOf.get(object.id)!);
      populated = true;
    }
  }
  // Une grille entrée dans le voyage après son contenu le garde aussi.
  for (const unit of new Set([...picked.keys()].map(id => scene.unitOf.get(id)!))) {
    if (!inMovingGrid(unit)) continue;
    layout.attach(unit, unit.parentId!);
    for (const member of unit.members) picked.delete(member.id);
  }
  const roots: AreaUnit[] = [];
  for (const unit of scene.units) {
    if (!inGesture(unit, moving) || !unit.members.length || carried.has(unit)) continue;
    if (unit.members.every(member => { const parent = layout.parentOf(member.id); return parent === null || !moving.has(parent); })) roots.push(unit);
  }
  const objects = [...scene.objects.values()].filter(object => moving.has(object.id));
  return { ok: true, drag: { scene, objects, populated, picked, carried, roots, moving } };
}

const inGesture = ({ objects, pieces }: AreaUnit, moving: ReadonlySet<string>) =>
  pieces ? objects.some(object => moving.has(object.id)) : moving.has(objects[0].id);

const shifted = (box: Placement, dx: number, dy: number) => ({ x: box.x + dx, y: box.y + dy, w: box.w, h: box.h });

/** Zone de chaque objet si le geste s’arrêtait ici. `keepParents` correspond à la touche Ctrl. */
export function resolveAreaDrag({ scene, objects, picked, carried, roots, moving }: AreaDrag, dx: number, dy: number, keepParents = false): AreaDrop {
  const drop: AreaDrop = { parents: new Map(), targetIds: new Set(), takenIds: new Set(), crowded: false };
  if (keepParents) return drop;
  const layout = areaLayout(scene);
  for (const [id, parentId] of picked) {
    const unit = scene.unitOf.get(id)!;
    if (layout.parentOf(id) !== parentId) layout.attach(unit, parentId);
  }
  const stillFrames = scene.frames.filter(frame => !moving.has(frame.id));
  const places = new Map<string, Point>();
  for (const unit of roots) {
    if (!unit.eligible) continue;
    if (unit.pieces && unit.members.some(member => !moving.has(member.id))) {
      // Une branche seule se déplace : la carte entière entre dans une zone ou la quitte. Celle qui en dépassait déjà y reste.
      const box = united(unit.members.map(member => moving.has(member.id) ? shifted(scene.box(member), dx, dy) : scene.box(member)))!;
      const target = staysInGrid(scene, unit, box, stillFrames, { dx, dy, moving, places }) ?? overflowed(scene, unit, box, stillFrames) ?? settle(scene, layout, unit, box, stillFrames);
      if (!target) continue;
      drop.targetIds.add(target.id);
      for (const member of unit.objects) drop.takenIds.add(member.id);
      continue;
    }
    const target = enterGrid(scene, layout, unit, shifted(unit.box!, dx, dy), moving, places, drop)
      ?? settle(scene, layout, unit, shifted(unit.box!, dx, dy), stillFrames);
    if (!target) continue;
    drop.targetIds.add(target.id);
    for (const member of unit.objects) drop.takenIds.add(member.id);
  }
  for (const [unit, tableId] of carried) followTable(scene, layout, unit, scene.objects.get(tableId)!, { dx, dy, moving, places, drop, frames: stillFrames });
  const placed = new Map(objects.filter(object => object.type === 'frame' && !object.gridArea)
    .map(frame => [frame.id, shifted(frame, dx, dy)]));
  const { taken, full } = takeCovered(scene, layout, placed, unit => !inGesture(unit, moving), scene.limit - moving.size);
  for (const [id, parentId] of taken) {
    drop.takenIds.add(id);
    if (placed.has(parentId)) drop.targetIds.add(parentId);
  }
  collectParents(scene, layout, drop.parents);
  drop.crowded = full || layout.isCrowded();
  if (places.size) drop.places = places;
  return drop;
}

/**
 * Grille où tombe le milieu d’un objet, s’il n’y a pas de zone plus petite dessous. Il se pose sous les post-it ; un groupe y entre d’un bloc.
 * `places` retient ceux que le même geste a déjà posés.
 */
function enterGrid(scene: AreaScene, layout: AreaLayout, unit: AreaUnit, box: Placement, moving: ReadonlySet<string>,
  places: Map<string, Point>, drop: AreaDrop): BoardObject | undefined {
  const current = unit.parentId ? scene.gridTargets.find(({ id }) => id === unit.parentId) : undefined;
  if (!fitsGridBlock(unit.members, scene.gridBlocks)) return undefined;
  const enters = entersGrids(scene, unit);
  const grid = current?.locked ? current : scene.gridTargets.find(area => (enters || area === current) && !moving.has(area.id) && overGrid(area, box) && layout.accepts(unit, area));
  if (!grid) return undefined;
  const smaller = scene.frames.find(frame => !moving.has(frame.id) && surfaceOf(frame) < surfaceOf(grid) && holdsUnit(frame, unit, box));
  if (smaller && !grid.locked) return undefined;
  const placed = [...places.keys()].filter(id => layout.parentOf(id) === grid.id);
  const others = [...othersOf(scene.objects.values(), grid.id).filter(({ id }) => !moving.has(id)),
    ...placed.map(id => ({ ...scene.objects.get(id)!, ...places.get(id) }))];
  const point = placeInGrid(grid as Parameters<typeof placeInGrid>[0], unit.members, box, others, id => scene.objects.get(id), { stays: grid === current });
  if (point === 'wide') drop.wide = true;
  if (!point || point === 'wide') return undefined;
  layout.attach(unit, grid.id);
  // Une zone emmène son contenu, et les grilles posées dessus.
  const carried = new Set(unit.objects.map(({ id }) => id));
  const follows = (id: string) => {
    let at: string | undefined = id;
    for (let depth = 0; at && depth <= depthLimit; depth += 1, at = layout.parentOf(at) ?? scene.gridHolders.get(at)?.id) if (carried.has(at)) return true;
    return false;
  };
  if (unit.frames.length) for (const id of [...moving].filter(follows)) carried.add(id);
  for (const id of carried) {
    const member = scene.objects.get(id)!;
    places.set(id, { x: member.x + point.x - unit.box!.x, y: member.y + point.y - unit.box!.y });
  }
  return grid;
}

/**
 * Une carte mentale dont une branche se déplace reste dans sa grille tant que son milieu y tombe, ou s’il n’y tombait déjà plus. La branche ne
 * monte pas sur les post-it, et ne passe pas les côtés.
 */
function staysInGrid(scene: AreaScene, unit: AreaUnit, box: Placement, frames: readonly BoardObject[],
  { dx, dy, moving, places }: { dx: number; dy: number; moving: ReadonlySet<string>; places: Map<string, Point> }): BoardObject | undefined {
  const grid = unit.parentId ? scene.gridTargets.find(({ id }) => id === unit.parentId) : undefined;
  if (!grid || !grid.locked && (!keepsMap(grid, unit, box) || frames.some(frame => holdsUnit(frame, unit, box)))) return undefined;
  const branch = unit.members.filter(({ id }) => moving.has(id));
  const from = united(branch.map(member => scene.box(member)))!;
  const moved = { ...from, x: from.x + dx };
  const sides = from.x >= grid.x && from.x + from.w <= grid.x + grid.w;
  const slide = sides ? (insideGrid(grid, moved) ?? moved.x) - moved.x : 0;
  const lift = lineUnderNotes(grid as Parameters<typeof lineUnderNotes>[0], id => scene.objects.get(id)) - from.y - dy;
  if (lift > 0 || slide) for (const { id, x, y } of branch) places.set(id, { x: x + dx + slide, y: y + dy + Math.max(lift, 0) });
  return grid;
}

/** Une carte plus large que sa grille, dont le milieu est déjà dehors, n’en sort pas parce qu’un de ses nœuds bouge. */
const keepsMap = (grid: BoardObject, unit: AreaUnit, box: Placement) => overGrid(grid, box) || Boolean(unit.pieces) && (!overGrid(grid, unit.box!) || unit.box!.w > grid.w);

/** Un objet posé sur un tableau garde sa place dessus, et entre avec lui dans la zone qui les tient tous deux. */
function followTable(scene: AreaScene, layout: AreaLayout, unit: AreaUnit, table: BoardObject, { dx, dy, moving, places, drop, frames }: {
  dx: number; dy: number; moving: ReadonlySet<string>; places: Map<string, Point>; drop: AreaDrop; frames: readonly BoardObject[] }) {
  const place = places.get(table.id);
  if (place) {
    [dx, dy] = [place.x - table.x, place.y - table.y];
    for (const object of unit.objects) places.set(object.id, { x: object.x + dx, y: object.y + dy });
  }
  const parent = layout.parentOf(unit.members[0].id);
  if (parent !== null && moving.has(parent)) return;
  const holder = layout.parentOf(table.id);
  const grid = holder ? scene.objects.get(holder) : undefined;
  let target: BoardObject | undefined;
  if (grid?.gridArea) {
    const enters = entersGrids(scene, unit) && layout.accepts(unit, grid);
    layout.attach(unit, enters ? grid.id : null);
    if (enters) target = grid;
  } else target = settle(scene, layout, unit, shifted(unit.box!, dx, dy), frames);
  if (target && drop.targetIds.has(target.id)) for (const object of unit.objects) drop.takenIds.add(object.id);
}

/** Zone dont une carte mentale dépassait déjà avant le geste : elle y reste, sauf si une autre zone l’entoure. */
function overflowed(scene: AreaScene, unit: AreaUnit, box: Placement, frames: readonly BoardObject[]) {
  const current = unit.pieces && unit.parentId ? scene.objects.get(unit.parentId) : undefined;
  return current && !current.gridArea && !containsPlacement(current, unit.box!) && !frames.some(frame => holdsUnit(frame, unit, box)) ? current : undefined;
}

/** Rattache un objet à la plus petite zone qui l’entoure à cette place. */
function settle(scene: AreaScene, layout: AreaLayout, unit: AreaUnit, box: Placement, frames: readonly BoardObject[]) {
  const current = unit.parentId ? scene.objects.get(unit.parentId) : undefined;
  const holds = (frame: BoardObject) => holdsUnit(frame, unit, box) && layout.accepts(unit, frame);
  let target = frames.find(holds);
  // Un objet déplacé à l’intérieur d’une zone verrouillée y reste.
  if (current?.locked && holds(current) && (!target || surfaceOf(current) < surfaceOf(target))) target = current;
  layout.attach(unit, target?.id ?? null);
  return target;
}

/** Zone de chaque objet quand plusieurs prennent ensemble une nouvelle place ou une nouvelle taille. */
export function placedMembers(scene: AreaScene, places: ReadonlyMap<string, Partial<Placement>>,
  box: (object: BoardObject) => Placement = rotatedShapeBounds): Pick<AreaDrop, 'parents' | 'crowded'> {
  const parents: AreaDrop['parents'] = new Map();
  const layout = areaLayout(scene);
  for (const unit of new Set([...places.keys()].map(id => scene.unitOf.get(id)))) {
    if (!unit?.eligible) continue;
    const placed = united(unit.members.map(member => box({ ...member, ...places.get(member.id) })))!;
    // Aligné ou agrandi, un objet reste dans sa grille ; il n’entre dans une autre que lâché par la souris.
    const grid = unit.parentId ? scene.objects.get(unit.parentId) : undefined;
    if (grid?.gridArea && (grid.locked || (unit.members.every(member => places.has(member.id)) ? overGrid(grid, placed) : keepsMap(grid, unit, placed)))) continue;
    if (overflowed(scene, unit, placed, scene.frames)) continue;
    const former = unit.parentId;
    if (settle(scene, layout, unit, placed, scene.frames) || !former) continue;
    // Sorti d’une zone que tient une grille, il reste à cette grille s’il est encore dessus.
    const around = gridAround(scene, layout, unit, former, placed);
    if (around) layout.attach(unit, around.id);
  }
  collectParents(scene, layout, parents);
  return { parents, crowded: layout.isCrowded() };
}

/** Grille qui tient la zone que quitte un objet, s’il est toujours au-dessus d’elle. */
function gridAround(scene: AreaScene, layout: AreaLayout, unit: AreaUnit, frameId: string, box: Placement) {
  return scene.gridBlocks ? scene.gridTargets.find(grid => !grid.locked && grid.id !== frameId && layout.isWithin(frameId, grid.id) && overGrid(grid, box) && entersGrids(scene, unit)) : undefined;
}

function collectParents(scene: AreaScene, layout: AreaLayout, parents: Map<string, string | null>) {
  for (const [id, parentId] of layout.parents) {
    if (parentId !== (scene.objects.get(id)?.frameParentId ?? null)) parents.set(id, parentId);
  }
}

/** Contenu d’une zone après un changement de taille : ce qui sort la quitte, ce qu’elle couvre y entre. */
export function resizeArea(scene: AreaScene, frame: BoardObject, geometry: Placement): AreaDrop {
  const drop: AreaDrop = { parents: new Map(), targetIds: new Set(), takenIds: new Set(), crowded: false };
  if (frame.gridArea || frame.locked) return drop;
  const layout = areaLayout(scene);
  let released = 0;
  for (const unit of new Set((scene.children.get(frame.id) ?? []).map(child => scene.unitOf.get(child.id)!))) {
    if (!unit.eligible && !unit.covered || unit.parentId !== frame.id || !containsPlacement(frame, unit.box!) || containsPlacement(geometry, unit.box!)) continue;
    const target = scene.frames.find(area => area.id !== frame.id && layout.isWithin(frame.id, area.id) && holdsUnit(area, unit, unit.box!))
      // Le serveur ne fait pas entrer un objet verrouillé dans une grille.
      ?? (unit.eligible ? gridAround(scene, layout, unit, frame.id, unit.box!) : undefined);
    layout.attach(unit, target?.id ?? null);
    released += unit.members.length;
  }
  const { taken, full } = takeCovered(scene, layout, new Map([[frame.id, geometry]]),
    unit => !unit.members.some(member => layout.isWithin(frame.id, member.id)) && !unit.members.some(member => layout.parents.has(member.id)),
    scene.limit - 1 - released, true);
  if (taken.size) drop.targetIds.add(frame.id);
  for (const id of taken.keys()) drop.takenIds.add(id);
  collectParents(scene, layout, drop.parents);
  drop.crowded = full || layout.isCrowded();
  return drop;
}

/**
 * Zone nouvelle : elle entre dans la plus petite zone qui la contient et prend les objets qu’elle entoure. Ceux de `picked`, que la
 * personne a choisis, y entrent même s’ils sont à une autre zone ; `parted` dit qu’ils ont alors quitté celle qui les tenait tous.
 * Ceux de `moving` ne sont pas là où le tableau les croit.
 */
export function createArea(scene: AreaScene, frame: BoardObject, picked: readonly string[] = [],
  moving?: ReadonlySet<string>): AreaDrop & { parentId: string | null; parted: boolean } {
  const drop: AreaDrop = { parents: new Map(), targetIds: new Set(), takenIds: new Set(), crowded: false };
  const unit: AreaUnit = { objects: [frame], members: [frame], frames: [frame], box: frame, parentId: null, locked: false, eligible: true, covered: false };
  const layout = areaLayout(scene, frame);
  // Tracée autour d’une grille, elle n’entre pas sous une autre grille : ce qu’elle porte ne suivrait pas le rangement.
  const carries = scene.gridBlocks && [...scene.objects.values()].some(object => object.gridArea && !moving?.has(object.id) && containsPlacement(frame, object));
  const parent = scene.frames.find(area => !moving?.has(area.id) && holdsUnit(area, unit, frame)
    && !(carries && gridAbove(area.id, id => scene.objects.get(id))) && layout.accepts(unit, area));
  const grid = parent || carries || !scene.gridBlocks ? undefined : gridUnder(scene, layout, unit, moving);
  if (parent ?? grid) layout.attach(unit, (parent ?? grid)!.id);
  let budget = scene.limit - 1;
  let left = false;
  const surrounded = surroundedUnits(scene, picked) ?? [];
  const chosen = new Set(surrounded.filter(({ eligible, covered }) => eligible || scene.lockedPicks && covered));
  for (const unit of chosen) {
    if (budget < unit.members.length || !layout.accepts(unit, frame)) { left = true; continue; }
    budget -= unit.members.length;
    layout.attach(unit, frame.id);
    for (const member of unit.members) drop.takenIds.add(member.id);
  }
  const { taken, full } = takeCovered(scene, layout, new Map([[frame.id, frame]]),
    unit => !chosen.has(unit) && !unit.members.some(member => moving?.has(member.id)), budget);
  for (const id of taken.keys()) drop.takenIds.add(id);
  collectParents(scene, layout, drop.parents);
  drop.parents.delete(frame.id);
  const holder = commonHolder(scene, surrounded);
  return { ...drop, crowded: left || full || layout.isCrowded(), parentId: (parent ?? grid)?.id ?? null, parted: !!holder && !layout.isWithin(frame.id, holder.id) };
}

/**
 * Ce qu’une zone neuve prendrait autour d’une sélection, ou rien si un des objets choisis ne peut pas entrer dans une zone. Le contenu
 * d’une zone choisie la suit, une ligne tenue aux deux bouts suit ses objets, une grille se pose dedans sans lui être rattachée.
 */
function surroundedUnits(scene: AreaScene, ids: readonly string[]): AreaUnit[] | undefined {
  const picked = new Set(ids);
  const units = new Set<AreaUnit>();
  for (const id of ids) {
    const unit = scene.unitOf.get(id);
    if (!unit) return undefined;
    let parent = scene.objects.get(id)?.frameParentId;
    for (let depth = 0; parent && !picked.has(parent) && depth < depthLimit; depth += 1) parent = scene.objects.get(parent)?.frameParentId;
    if (parent && picked.has(parent) || !unit.members.length) continue;
    if (!unit.eligible && !(scene.lockedPicks && unit.covered) && !scene.grids.includes(unit.objects[0])) return undefined;
    units.add(unit);
  }
  return units.size ? [...units] : undefined;
}

/** Zone où se trouvent déjà tous ces objets. Une grille y est posée sans lui être rattachée. */
function commonHolder(scene: AreaScene, units: readonly AreaUnit[]): BoardObject | undefined {
  const holders = new Set(units.map(({ parentId, objects }) => parentId ? scene.objects.get(parentId) : scene.gridHolders.get(objects[0].id)));
  return holders.size === 1 ? [...holders][0] : undefined;
}

/** Longueur d’un bord à l’autre, sans dépasser le second à cause d’un arrondi. */
function reach(from: number, to: number) {
  let size = to - from;
  // L’excès peut être plus petit que le plus petit pas de cette longueur : le retrait grandit jusqu’à compter.
  for (let excess = from + size - to; excess > 0; excess *= 2) {
    while (size - excess < size && from + size > to) size -= excess;
    if (from + size <= to) break;
  }
  return size;
}

/**
 * Place d’une zone neuve autour de la sélection, avec une marge que le bord d’un canevas limité peut réduire, jamais le contenu.
 * Celle du haut laisse la place du titre. La marge cède aussi pour rester dans la zone de la sélection, tant que le titre tient
 * au-dessus du contenu. Rien si une zone ne peut pas tenir la sélection.
 */
export function areaAround(scene: AreaScene, ids: readonly string[], margin: number,
  canvas: Placement = { x: -coordinateLimit, y: -coordinateLimit, w: 2 * coordinateLimit, h: 2 * coordinateLimit },
  top = margin): Placement | undefined {
  const units = surroundedUnits(scene, ids) ?? [];
  const box = united(units.flatMap(unit =>
    [...(unit.box ? [unit.box] : []), ...unit.objects.filter(object => object.type === 'frame').map(titledFrameBox)]));
  if (!box) return undefined;
  const within = (...limits: Placement[]): Placement => {
    const x = Math.min(box.x, Math.max(...limits.map(limit => limit.x), box.x - margin));
    const y = Math.min(box.y, Math.max(...limits.map(limit => limit.y), box.y - top));
    const right = Math.max(box.x + box.w, Math.min(...limits.map(limit => limit.x + limit.w), box.x + box.w + margin));
    const bottom = Math.max(box.y + box.h, Math.min(...limits.map(limit => limit.y + limit.h), box.y + box.h + margin));
    return { x, y, w: reach(x, right), h: reach(y, bottom) };
  };
  const holder = commonHolder(scene, units);
  const held = holder && within(canvas, holder);
  // Une zone de même taille n’entre pas dans l’autre.
  return held && containsPlacement(holder, held) && (held.w !== holder.w || held.h !== holder.h)
    && box.y - held.y >= Math.min(top, newFrameTitleBottom) ? held : within(canvas);
}

/** Grille où un objet dessiné ou collé se trouve déjà sous les post-it : il y entre sans bouger ; posé sur eux, il reste libre. */
function gridUnder(scene: AreaScene, layout: AreaLayout, unit: AreaUnit, moving?: ReadonlySet<string>, added?: ReadonlySet<string>) {
  const grid = scene.gridTargets.find(area => !area.locked && !added?.has(area.id) && !moving?.has(area.id) && overGrid(area, unit.box!));
  if (!grid || !entersGrids(scene, unit)
    || scene.frames.some(frame => !moving?.has(frame.id) && !added?.has(frame.id) && surfaceOf(frame) < surfaceOf(grid) && holdsUnit(frame, unit, unit.box!))
    || !layout.accepts(unit, grid)) return undefined;
  const point = placeInGrid(grid as Parameters<typeof placeInGrid>[0], unit.members, unit.box!, [], id => scene.objects.get(id), { still: true });
  return typeof point === 'object' ? grid : undefined;
}

/** Objets nouveaux avec la zone où ils tombent ; ceux qui en ont déjà une la gardent. Les zones de `moving` ne sont pas là où le tableau les croit. */
export function joinAreas(scene: AreaScene, created: readonly BoardObject[], moving?: ReadonlySet<string>): BoardObject[] {
  const layout = areaLayout(scene);
  const units = new Set(created.flatMap(object => scene.unitOf.get(object.id) ?? []));
  const added = new Set(created.map(object => object.id));
  for (const unit of units) {
    if (unit.pieces && unit.objects.some(object => !added.has(object.id))) {
      // Un nœud ajouté à une carte suit la zone de cette carte.
      const zone = unit.parentId ? scene.objects.get(unit.parentId) : undefined;
      const nodes = { ...unit, members: unit.members.filter(member => added.has(member.id) && member.frameParentId == null) };
      if (zone && (!zone.gridArea || scene.gridBlocks) && nodes.members.length && !unit.frames.length && layout.accepts(nodes, zone)) layout.attach(nodes, zone.id);
      continue;
    }
    if (!unit.eligible || unit.parentId !== null || unit.objects.some(object => !added.has(object.id))) continue;
    const grid = gridUnder(scene, layout, unit, moving, added);
    if (grid) { layout.attach(unit, grid.id); continue; }
    const area = scene.frames.find(frame => !added.has(frame.id) && !moving?.has(frame.id) && holdsUnit(frame, unit, unit.box!) && layout.accepts(unit, frame));
    if (area) layout.attach(unit, area.id);
  }
  return created.map(object => {
    const parentId = layout.parents.get(object.id);
    return parentId ? { ...object, frameParentId: parentId } : object;
  });
}

/** Zone de chaque nœud d’une carte mentale : une branche rattachée à `nodeId` suit sa carte, et `areaId` range la carte entière. */
export function mapParents(scene: AreaScene, nodeId: string, { branch, areaId }: { branch?: ReadonlySet<string>; areaId?: string | null }): Map<string, string | null> {
  const parents = new Map<string, string | null>();
  const unit = scene.unitOf.get(nodeId);
  if (!unit?.pieces) return parents;
  const layout = areaLayout(scene);
  const zone = scene.objects.get((areaId === undefined ? unit.parentId : areaId) ?? '');
  const members = branch ? [...branch].flatMap(id => scene.objects.get(id) ?? []) : unit.members;
  const moved = { ...unit, members, frames: branch ? [] : unit.frames };
  layout.attach(moved, zone && (!zone.gridArea || scene.gridBlocks) && layout.accepts(moved, zone) ? zone.id : null);
  collectParents(scene, layout, parents);
  return parents;
}

type AreaPatch = Partial<Placement> & { frameParentId?: string | null };
export type AreaUpdate = { kind: 'update'; objectId: string; patch: AreaPatch; expectedFrameLayout: FrameLayoutGuard };

/** Modifications à envoyer d’un bloc : les départs libèrent leur place avant les arrivées. */
export function areaUpdates(objects: ReadonlyMap<string, BoardObject>, parents: ReadonlyMap<string, string | null>, geometry: ReadonlyMap<string, Partial<Placement>> = new Map()): FrameLayoutResult<{ operations: AreaUpdate[] }> {
  const operations: AreaUpdate[] = [];
  for (const id of new Set([...geometry.keys(), ...parents.keys()])) {
    const object = objects.get(id);
    if (!object) return failure('frame_layout_changed', { objectId: id });
    const patch: AreaPatch = { ...geometry.get(id), ...(parents.has(id) && { frameParentId: parents.get(id) }) };
    if ([patch.x ?? 0, patch.y ?? 0].some(value => !Number.isFinite(value) || Math.abs(value) > coordinateLimit)) {
      return failure('frame_layout_coordinates', { objectId: id });
    }
    operations.push({ kind: 'update', objectId: id, patch, expectedFrameLayout: frameLayoutGuard(object) });
  }
  const rank = ({ patch: { frameParentId } }: AreaUpdate) => frameParentId === null ? 0 : frameParentId === undefined ? 1 : 2;
  return { ok: true, operations: operations.sort((a, b) => rank(a) - rank(b)) };
}

/**
 * Supprimer des zones en gardant leur contenu : il passe à la zone du dessus. Une grille n’en a pas : ses post-it vont à celle
 * où elle est posée, tant que cette zone peut les recevoir.
 */
export function releaseAreas(objects: readonly BoardObject[], frameIds: ReadonlySet<string>, limit = areaMemberLimit, lockedContent = false): FrameLayoutResult<{ operations: AreaUpdate[] }> {
  const index = frameIndex(objects);
  const { objects: byId, children } = index;
  const parents = new Map<string, string | null>();
  const grids = [...frameIds].some(id => byId.get(id)?.gridArea) ? objects.filter(object => object.gridArea) : [];
  const holders = gridHolders(objects, grids,
    objects.filter(object => object.type === 'frame' && !object.gridArea && !object.locked && !frameIds.has(object.id)));
  const sizes = new Map<string, number>();
  const receives = (holder: BoardObject, count: number) => {
    const path = ancestry(index, holder);
    if (!path || path.depth >= depthLimit) return false;
    const size = (sizes.get(path.root.id) ?? branch(index, path.root, limit)?.ids.size ?? limit) + count;
    if (size > limit) return false;
    sizes.set(path.root.id, size);
    return true;
  };
  for (const id of frameIds) {
    const holder = holders.get(id);
    // Une colonne supprimée rend ses post-it au tableau, et non au planificateur.
    let above = isPlannerColumn(byId.get(id)) ? null : holder ? receives(holder, children.get(id)?.length ?? 0) ? holder.id : null : byId.get(id)?.frameParentId ?? null;
    for (let step = 0; above !== null && frameIds.has(above) && step <= depthLimit; step += 1) above = byId.get(above)?.frameParentId ?? null;
    // Une grille ne range un post-it que par sa propre commande : il va au tableau, avec son groupe.
    const loose = new Set((children.get(id) ?? []).flatMap(child => child.type === 'sticky' ? [child.groupId ?? child.id] : []));
    for (const child of children.get(id) ?? []) {
      if (frameIds.has(child.id)) continue;
      if (child.locked) {
        // Sa place ne change pas : le serveur laisse partir la zone qui tient un objet verrouillé, hors des grilles et des zones verrouillées.
        const area = byId.get(id), next = above === null ? undefined : byId.get(above);
        if (!lockedContent || area?.locked || area?.gridArea) return failure('frame_layout_locked', { objectId: child.id, groupId: child.groupId ?? undefined });
        const box = rotatedShapeBounds(child);
        parents.set(child.id, next && !next.locked && !next.gridArea && next.x <= box.x && next.y <= box.y
          && next.x + next.w >= box.x + box.w && next.y + next.h >= box.y + box.h ? next.id : null);
        // Un groupe reste entier : il va au tableau avec son objet verrouillé.
        if (child.groupId && parents.get(child.id) === null) for (const mate of children.get(id) ?? []) if (mate.groupId === child.groupId) parents.set(mate.id, null);
        continue;
      }
      if (parents.has(child.id)) continue;
      parents.set(child.id, above !== null && byId.get(above)?.gridArea && loose.has(child.groupId ?? child.id) ? null : above);
    }
  }
  return areaUpdates(byId, parents);
}
