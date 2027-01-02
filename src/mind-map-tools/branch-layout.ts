import type { BoardObject, Point } from '../model';
import { createMindMapNode, isMindMapNode, mindMapNodeSize, type MindMapNode, type MindMapRelation } from '../mind-map.ts';
import { layoutTree, mindMapColumnGap, mindMapRowGap, type TreeNode } from './tree-layout.ts';

export type MindMapSide = 'right' | 'left' | 'bottom' | 'top';
export type MindMapDirection = 'horizontal' | 'vertical';
type Box = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type Size = Pick<Box, 'w' | 'h'>;
/** Nouvelle place des nœuds qui ont bougé, par identifiant. */
export type MindMapMoves = Map<string, Point>;

const coordinateLimit = 1e8;
/** Places essayées pour une branche entière : au-delà, la carte est trop serrée et la page attendrait. */
const placeAttempts = 200;
const within = ({ x, y }: Point) => Math.abs(x) <= coordinateLimit && Math.abs(y) <= coordinateLimit;
const isSideways = (side: MindMapSide) => side === 'right' || side === 'left';
const opposite: Record<MindMapSide, MindMapSide> = { right: 'left', left: 'right', bottom: 'top', top: 'bottom' };
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Une carte et ses positions en cours de calcul. Les objets d’origine ne changent pas. */
class MindMapScene {
  readonly nodes = new Map<string, MindMapNode>();
  readonly #children = new Map<string, string[]>();
  readonly #fixed: (node: MindMapNode) => boolean;

  constructor(objects: readonly BoardObject[], fixed: (node: MindMapNode) => boolean = node => Boolean(node.locked)) {
    this.#fixed = fixed;
    for (const object of objects) {
      if (!isMindMapNode(object)) continue;
      this.nodes.set(object.id, object);
      if (object.mindMapParentId === null) continue;
      const siblings = this.#children.get(object.mindMapParentId);
      if (siblings) siblings.push(object.id);
      else this.#children.set(object.mindMapParentId, [object.id]);
    }
  }

  parent(node: MindMapNode) {
    return node.mindMapParentId === null ? undefined : this.nodes.get(node.mindMapParentId);
  }

  children(id: string) {
    return (this.#children.get(id) ?? []).map(child => this.nodes.get(child)!);
  }

  /** Le nœud et tous ses descendants. */
  branch(id: string) {
    const ids = new Set([id]);
    for (const next of ids) for (const child of this.#children.get(next) ?? []) ids.add(child);
    return [...ids].map(next => this.nodes.get(next)!);
  }

  /**
   * Côté du parent où se trouve un enfant. En diagonale, l’alignement avec un voisin qui, lui, fait face au parent tranche : une colonne
   * partage son bord vertical, une rangée son bord horizontal. Puis l’écart habituel, un voisin lui-même en diagonale, et le plus grand écart.
   */
  side(node: MindMapNode): MindMapSide {
    const parent = this.parent(node);
    if (!parent) return 'right';
    const right = node.x - parent.x - parent.w, left = parent.x - node.x - node.w;
    const down = node.y - parent.y - parent.h, up = parent.y - node.y - node.h;
    const sideways = Math.max(right, left), upright = Math.max(down, up);
    const horizontal: MindMapSide = right >= left ? 'right' : 'left';
    const vertical: MindMapSide = down >= up ? 'bottom' : 'top';
    if (sideways < 0 || upright < 0) return sideways >= upright ? horizontal : vertical;
    const near = (a: number, b: number) => Math.abs(a - b) < 1;
    const others = this.children(parent.id).filter(({ id }) => id !== node.id);
    const column = others.filter(other => horizontal === 'right' ? near(other.x, node.x) : near(other.x + other.w, node.x + node.w));
    const row = others.filter(other => vertical === 'bottom' ? near(other.y, node.y) : near(other.y + other.h, node.y + node.h));
    const beside = column.some(other => other.y < parent.y + parent.h && parent.y < other.y + other.h);
    const facing = row.some(other => other.x < parent.x + parent.w && parent.x < other.x + other.w);
    if (beside !== facing) return beside ? horizontal : vertical;
    if (near(sideways, mindMapColumnGap) !== near(upright, mindMapColumnGap)) return near(sideways, mindMapColumnGap) ? horizontal : vertical;
    if (Boolean(column.length) !== Boolean(row.length)) return column.length ? horizontal : vertical;
    return sideways >= upright ? horizontal : vertical;
  }

  /** Enfants d’un même côté, de haut en bas ou de gauche à droite. */
  row(parentId: string, side: MindMapSide) {
    const middle = (node: Box) => isSideways(side) ? node.y + node.h / 2 : node.x + node.w / 2;
    return this.children(parentId).filter(child => this.side(child) === side).sort((a, b) => middle(a) - middle(b));
  }

  bounds(id: string): Box {
    const branch = this.branch(id);
    const x = Math.min(...branch.map(node => node.x)), y = Math.min(...branch.map(node => node.y));
    return { x, y, w: Math.max(...branch.map(node => node.x + node.w)) - x, h: Math.max(...branch.map(node => node.y + node.h)) - y };
  }

  add(node: MindMapNode) {
    this.nodes.set(node.id, node);
    const parentId = node.mindMapParentId!;
    this.#children.set(parentId, [...this.#children.get(parentId) ?? [], node.id]);
  }

  /** Déplace une branche entière, ou rien si l’un de ses nœuds doit rester en place. */
  shift(id: string, dx: number, dy: number) {
    const branch = this.branch(id);
    if (branch.some(node => this.#fixed(node) || !within({ x: node.x + dx, y: node.y + dy }))) return false;
    for (const node of branch) this.nodes.set(node.id, { ...node, x: node.x + dx, y: node.y + dy });
    return true;
  }

  moves(before: MindMapScene): MindMapMoves {
    return new Map([...this.nodes].flatMap(([id, { x, y }]) => {
      const original = before.nodes.get(id);
      return original && (original.x !== x || original.y !== y) ? [[id, { x, y }]] : [];
    }));
  }

  /**
   * Autour d’un nœud qui vient d’arriver ou de grandir, les branches voisines s’écartent, niveau après niveau. `ranks` : la carte d’avant,
   * qui dit leur ordre ; un nœud très agrandi aurait son milieu plus bas que celui d’en dessous, qui passerait au-dessus de lui.
   */
  spread(id: string, sides: ReadonlyMap<string, MindMapSide>, previous?: string, ranks: MindMapScene = this) {
    const order = new Map<string, string[]>();
    for (let node = this.nodes.get(id); node && !order.has(node.id); node = this.parent(node)) {
      const parent = this.parent(node);
      if (parent) order.set(node.id, ranks.row(parent.id, sides.get(node.id) ?? this.side(node)).map(sibling => sibling.id));
    }
    // Le nouveau nœud occupe la place de celui qu’il va écarter : leurs positions seules ne disent pas lequel vient d’abord.
    const own = previous && order.get(id);
    if (own) {
      own.splice(own.indexOf(id), 1);
      own.splice(own.indexOf(previous) + 1, 0, id);
    }
    for (const [current, row] of order) {
      const node = this.nodes.get(current)!;
      const sideways = isSideways(sides.get(current) ?? this.side(node));
      const span = (box: Box) => sideways ? [box.y, box.y + box.h] : [box.x, box.x + box.w];
      const at = row.indexOf(current);
      let [start, end] = span(this.bounds(current));
      const push = (sibling: string, by: number) => sideways ? this.shift(sibling, 0, by) : this.shift(sibling, by, 0);
      for (const sibling of row.slice(at + 1)) {
        const [from, to] = span(this.bounds(sibling));
        const by = end + mindMapRowGap - from;
        if (by <= 0) { end = Math.max(end, to); continue; }
        if (!push(sibling, by)) return false;
        end = to + by;
      }
      for (const sibling of row.slice(0, at).reverse()) {
        const [from, to] = span(this.bounds(sibling));
        const by = to + mindMapRowGap - start;
        if (by <= 0) { start = Math.min(start, from); continue; }
        if (!push(sibling, -by)) return false;
        start = from - by;
      }
    }
    return true;
  }

  /** Aucun nœud déplacé ou ajouté n’en recouvre un autre, sauf ceux qui se recouvraient déjà. */
  clear(before: MindMapScene) {
    const nodes = [...this.nodes.values()];
    return nodes.filter(node => {
      const original = before.nodes.get(node.id);
      return !original || original.x !== node.x || original.y !== node.y || original.w !== node.w || original.h !== node.h;
    }).every(node => nodes.every(other => {
      if (other.id === node.id || !overlap(node, other)) return true;
      const [first, second] = [before.nodes.get(node.id), before.nodes.get(other.id)];
      return Boolean(first && second && overlap(first, second));
    }));
  }
}

function beside(parent: Box, side: MindMapSide, neighbour?: Box, { w, h }: Size = mindMapNodeSize): Point {
  if (isSideways(side)) {
    return { x: side === 'right' ? neighbour?.x ?? parent.x + parent.w + mindMapColumnGap
      : neighbour ? neighbour.x + neighbour.w - w : parent.x - mindMapColumnGap - w,
      y: neighbour?.y ?? parent.y + (parent.h - h) / 2 };
  }
  return { x: neighbour?.x ?? parent.x + (parent.w - w) / 2,
    y: side === 'bottom' ? neighbour?.y ?? parent.y + parent.h + mindMapColumnGap
      : neighbour ? neighbour.y + neighbour.h - h : parent.y - mindMapColumnGap - h };
}

/** Première place libre dans la même colonne, ou la même rangée. */
function freePlace(scene: MindMapScene, from: Box, side: MindMapSide): Point {
  let place = from;
  const nodes = [...scene.nodes.values()];
  for (;;) {
    const met = nodes.find(node => overlap(node, place));
    if (!met) return { x: place.x, y: place.y };
    place = isSideways(side) ? { ...place, y: met.y + met.h + mindMapRowGap } : { ...place, x: met.x + met.w + mindMapRowGap };
  }
}

/** Côté où Tab ajoute : celui du dernier enfant, sinon celui par lequel la carte arrive au nœud, à droite au départ. */
export function nextMindMapSide(objects: readonly BoardObject[], nodeId: string): MindMapSide {
  const scene = new MindMapScene(objects);
  const node = scene.nodes.get(nodeId);
  const last = scene.children(nodeId).at(-1);
  return last ? scene.side(last) : node ? scene.side(node) : 'right';
}

/**
 * Place un enfant, ou un voisin juste après le nœud choisi. Les branches voisines s’écartent ; si l’une d’elles ne peut pas bouger, le
 * nouveau nœud prend la première place libre.
 */
export function placeMindMapBranch(id: string, objects: readonly BoardObject[], selectedId: string, relation: MindMapRelation,
  { side, fixed }: { side?: MindMapSide; fixed?: (node: MindMapNode) => boolean } = {}): { node: MindMapNode; moves: MindMapMoves } | null {
  const before = new MindMapScene(objects, fixed);
  const selected = before.nodes.get(selectedId);
  const parent = selected && (relation === 'child' ? selected : before.parent(selected));
  if (!selected || !parent) return null;
  const chosen = relation === 'sibling' ? before.side(selected) : side ?? nextMindMapSide(objects, parent.id);
  const candidate = (at: MindMapSide) => {
    const row = before.row(parent.id, at);
    const previous = relation === 'sibling' ? selected : row.at(-1);
    const place = beside(parent, at, previous);
    if (previous) {
      const box = before.bounds(previous.id);
      if (isSideways(at)) place.y = box.y + box.h + mindMapRowGap;
      else place.x = box.x + box.w + mindMapRowGap;
    }
    const node = createMindMapNode(id, place.x, place.y, parent.id);
    if (!within(node)) return null;
    const scene = new MindMapScene(objects, fixed);
    scene.add(node);
    if (scene.spread(id, new Map([[id, at]]), previous?.id) && scene.clear(before)) return { node, moves: scene.moves(before) };
    const free = { ...node, ...freePlace(before, node, at) };
    return within(free) ? { node: free, moves: new Map() as MindMapMoves } : null;
  };
  // Au bord du tableau, l’autre côté reste possible.
  return candidate(chosen) ?? (relation === 'child' && !side && !before.row(parent.id, chosen).length ? candidate(opposite[chosen]) : null);
}

/** Le nouveau nœud seul, posé là où rien d’autre n’a à bouger : ce qu’un visiteur peut écrire. */
export function createMindMapBranch(id: string, objects: readonly BoardObject[], selectedId: string, relation: MindMapRelation) {
  return placeMindMapBranch(id, objects, selectedId, relation, { fixed: () => true })?.node ?? null;
}

/**
 * Rattache une branche au bout des enfants d’un autre nœud : ses descendants la suivent, retournés si elle change de côté, et les
 * voisines s’écartent. Si l’une d’elles ne peut pas bouger, la branche entière prend la première place libre. Rien si aucune ne convient.
 */
export function attachedMindMapMoves(objects: readonly BoardObject[], nodeId: string, parentId: string, fixed?: (node: MindMapNode) => boolean): MindMapMoves | null {
  const before = new MindMapScene(objects, fixed);
  const node = before.nodes.get(nodeId), parent = before.nodes.get(parentId);
  if (!node || !parent || before.branch(nodeId).some(({ id }) => id === parentId)) return null;
  const side = nextMindMapSide(objects, parentId);
  const turned = node.mindMapParentId !== null && before.side(node) === opposite[side];
  const inside = new Set(before.branch(nodeId).map(({ id }) => id));
  const place = () => {
    const scene = new MindMapScene(objects.map(object => object.id === nodeId ? { ...object, mindMapParentId: parentId } : object), fixed);
    if (turned) for (const id of inside) {
      const { x, y, w, h } = scene.nodes.get(id)!;
      if (id !== nodeId) scene.nodes.set(id, { ...scene.nodes.get(id)!, ...isSideways(side) ? { x: 2 * node.x + node.w - x - w } : { y: 2 * node.y + node.h - y - h } });
    }
    return scene;
  };
  const scene = place();
  const previous = scene.row(parentId, side).filter(({ id }) => id !== nodeId).at(-1);
  const target = beside(parent, side, previous, node);
  if (previous) {
    // Le haut de la branche entière, et pas seulement celui de son premier nœud, passe sous la voisine.
    const above = scene.bounds(previous.id), own = scene.bounds(nodeId);
    if (isSideways(side)) target.y = above.y + above.h + mindMapRowGap + node.y - own.y;
    else target.x = above.x + above.w + mindMapRowGap + node.x - own.x;
  }
  if (!scene.shift(nodeId, target.x - node.x, target.y - node.y)) return null;
  if (scene.spread(nodeId, new Map([[nodeId, side]]), previous?.id) && scene.clear(before)) return scene.moves(before);
  const free = place();
  const others = [...free.nodes.values()].filter(({ id }) => !inside.has(id));
  let { x, y } = target;
  for (let step = 0; step < placeAttempts; step++) {
    const [dx, dy] = [x - node.x, y - node.y];
    let by = 0;
    for (const id of inside) {
      const own = free.nodes.get(id)!;
      const box = { ...own, x: own.x + dx, y: own.y + dy };
      for (const other of others) if (overlap(box, other)) by = Math.max(by, isSideways(side) ? other.y + other.h + mindMapRowGap - box.y : other.x + other.w + mindMapRowGap - box.x);
    }
    if (!by) return free.shift(nodeId, dx, dy) ? free.moves(before) : null;
    if (isSideways(side)) y += by;
    else x += by;
  }
  return null;
}

/**
 * Donne sa nouvelle taille à un nœud : le bord tourné vers son parent reste en place, ses enfants gardent leur écart. Si l’un de ceux qui
 * devraient s’écarter ne peut pas bouger, aucun ne bouge.
 */
export function resizeMindMapNode(objects: readonly BoardObject[], nodeId: string, size: Pick<Box, 'w' | 'h'> & Partial<Point>, fixed?: (node: MindMapNode) => boolean) {
  const before = new MindMapScene(objects, fixed);
  const node = before.nodes.get(nodeId);
  if (!node) return;
  // Étiré à la main, le nœud garde la place que le geste lui a donnée.
  const { x, y, w, h } = size.x !== undefined && size.y !== undefined ? { x: size.x, y: size.y, w: size.w, h: size.h } : resizedMindMapBox(objects, node, size);
  const sides = new Map(before.children(nodeId).map(child => [child.id, before.side(child)]));
  if (node.mindMapParentId !== null) sides.set(nodeId, before.side(node));
  const scene = new MindMapScene(objects, fixed);
  scene.nodes.set(nodeId, { ...node, x, y, w, h });
  const follows = [...sides].every(([id, side]) => id === nodeId
    || (isSideways(side) ? scene.shift(id, side === 'right' ? x + w - node.x - node.w : x - node.x, 0)
      : scene.shift(id, 0, side === 'bottom' ? y + h - node.y - node.h : y - node.y)));
  const moves: MindMapMoves = follows && scene.spread(nodeId, sides, undefined, before) ? scene.moves(before) : new Map();
  moves.delete(nodeId);
  return { box: { x, y, w, h }, moves };
}

/** Une branche écartée par un nœud qui grandissait : d’où elle venait et où elle a été posée. */
export type MindMapPush = ReadonlyMap<string, { from: Point; to: Point }>;

/**
 * Le nœud reprend la taille d’avant : les branches qu’il avait écartées reviennent, sauf celles qu’on a déplacées depuis. Si leur place
 * n’est plus libre, elles restent où elles sont. `box` et `moves` viennent de `resizeMindMapNode`.
 */
export function pullBackMindMap(objects: readonly BoardObject[], nodeId: string, box: Box, moves: MindMapMoves, pushed: MindMapPush,
  fixed?: (node: MindMapNode) => boolean): MindMapMoves {
  const before = new MindMapScene(objects, fixed);
  const scene = new MindMapScene(objects.map(object => object.id === nodeId ? { ...object, ...box } : { ...object, ...moves.get(object.id) }), fixed);
  const still = (node?: MindMapNode) => {
    const to = node && pushed.get(node.id)?.to;
    return Boolean(to && node.x === to.x && node.y === to.y);
  };
  for (const [id, { from }] of pushed) {
    const node = before.nodes.get(id);
    // Un descendant suit la branche qui le porte.
    if (!node || !still(node) || still(before.parent(node))) continue;
    const { x, y } = scene.nodes.get(id)!;
    scene.shift(id, from.x - x, from.y - y);
  }
  if (!scene.clear(before)) return moves;
  const all = scene.moves(before);
  all.delete(nodeId);
  return all;
}

/** La taille d’un nœud vient-elle de son texte ? Sinon elle a été choisie à la main, et le nœud ne rétrécit pas en dessous. */
export const sizedByText = (node: Size, fitted: Size) => Math.abs(fitted.w - node.w) <= 1 && Math.abs(fitted.h - node.h) <= 1;

export function resizedMindMapBox(objects: readonly BoardObject[], node: MindMapNode, { w, h }: Pick<Box, 'w' | 'h'>): Box {
  const side = node.mindMapParentId === null ? undefined : new MindMapScene(objects).side(node);
  return { x: side === 'right' ? node.x : side === 'left' ? node.x + node.w - w : node.x + (node.w - w) / 2,
    y: side === 'top' ? node.y + node.h - h : node.y, w, h };
}

/** Range toute la carte autour de son nœud principal, qui ne bouge pas. Chaque moitié reste de son côté. */
export function arrangeMindMap(objects: readonly BoardObject[], rootId: string, direction: MindMapDirection): MindMapMoves {
  const scene = new MindMapScene(objects);
  const root = scene.nodes.get(rootId);
  if (!root) return new Map();
  const vertical = direction === 'vertical';
  const middle = (node: Box, sideways: boolean) => sideways ? node.y + node.h / 2 : node.x + node.w / 2;
  const ordered = (nodes: MindMapNode[]) => {
    const rank = (node: MindMapNode) => scene.side(node);
    const places = new Map(nodes.map(node => [node.id, { side: rank(node), at: middle(node, isSideways(rank(node))) }]));
    const sides: MindMapSide[] = ['left', 'top', 'right', 'bottom'];
    return nodes.sort((a, b) => sides.indexOf(places.get(a.id)!.side) - sides.indexOf(places.get(b.id)!.side)
      || places.get(a.id)!.at - places.get(b.id)!.at);
  };
  const arranged: MindMapMoves = new Map();
  for (const start of [false, true]) {
    const half = ordered(scene.children(rootId)).filter(child => start === ['left', 'top'].includes(scene.side(child)));
    if (!half.length) continue;
    const tree: (TreeNode & { id: string })[] = [{ id: rootId, w: root.w, h: root.h, parent: null, depth: 0 }];
    const visit = (nodes: MindMapNode[], parent: number, depth: number) => {
      for (const { id, w, h } of nodes) {
        tree.push({ id, w, h, parent, depth });
        visit(ordered(scene.children(id)), tree.length - 1, depth + 1);
      }
    };
    visit(half, 0, 1);
    const places = layoutTree(tree, { vertical });
    for (const [index, { id, w, h }] of tree.entries()) {
      if (!index) continue;
      let dx = places[index].x - places[0].x, dy = places[index].y - places[0].y;
      if (start && vertical) dy = root.h - dy - h;
      else if (start) dx = root.w - dx - w;
      arranged.set(id, { x: root.x + dx, y: root.y + dy });
    }
  }
  for (const [id, { x, y }] of arranged) {
    const node = scene.nodes.get(id)!;
    if (node.x === x && node.y === y) arranged.delete(id);
  }
  return arranged;
}

/** Disposition que la place des enfants laisse voir ; une ancienne carte n’a rien à enregistrer. */
export function mindMapDirection(objects: readonly BoardObject[], rootId: string): MindMapDirection | undefined {
  const scene = new MindMapScene(objects);
  const sideways = scene.children(rootId).map(child => isSideways(scene.side(child)));
  if (!sideways.length) return;
  return sideways.every(Boolean) ? 'horizontal' : sideways.some(Boolean) ? undefined : 'vertical';
}

/** Nœuds choisis et tous leurs descendants, chaque parent avant ses enfants. */
export function mindMapBranchIds(objects: readonly BoardObject[], ids: readonly string[]) {
  const scene = new MindMapScene(objects);
  const branch = [...new Set(ids.flatMap(id => scene.nodes.has(id) ? scene.branch(id).map(node => node.id) : [id]))];
  const depths = new Map(branch.map(id => {
    const seen = new Set<string>();
    for (let node = scene.nodes.get(id); node && !seen.has(node.id); node = scene.parent(node)) seen.add(node.id);
    return [id, seen.size] as const;
  }));
  return new Set(branch.sort((a, b) => depths.get(a)! - depths.get(b)!));
}

/** Nœud où mène une flèche : un enfant, le parent ou le voisin de ce côté, sinon le nœud le plus proche de la même carte. */
export function mindMapNeighbour(objects: readonly BoardObject[], nodeId: string, direction: MindMapSide): MindMapNode | undefined {
  const scene = new MindMapScene(objects);
  const node = scene.nodes.get(nodeId);
  if (!node) return;
  const centre = (box: Box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
  const from = centre(node);
  const gap = (other: Box) => {
    const to = centre(other);
    const [along, across] = isSideways(direction) ? [to.x - from.x, to.y - from.y] : [to.y - from.y, to.x - from.x];
    return { along: direction === 'right' || direction === 'bottom' ? along : -along, across: Math.abs(across) };
  };
  const row = scene.row(nodeId, direction);
  if (row.length) return row.reduce((best, child) => gap(child).across < gap(best).across ? child : best);
  const parent = scene.parent(node);
  if (parent) {
    const side = scene.side(node);
    if (side === opposite[direction]) return parent;
    if (isSideways(side) !== isSideways(direction)) {
      const siblings = scene.row(parent.id, side);
      const next = siblings[siblings.findIndex(({ id }) => id === nodeId) + (direction === 'right' || direction === 'bottom' ? 1 : -1)];
      if (next) return next;
    }
  }
  let root = node;
  const seen = new Set([node.id]);
  for (let up = scene.parent(root); up && !seen.has(up.id); up = scene.parent(root)) { root = up; seen.add(up.id); }
  const distance = (other: Box) => { const { along, across } = gap(other); return along + across * 2; };
  return scene.branch(root.id).filter(other => { const { along, across } = gap(other); return other.id !== nodeId && along > 0 && across <= along * 2; })
    .sort((a, b) => distance(a) - distance(b))[0];
}
