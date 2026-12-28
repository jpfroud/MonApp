import { rotatedShapeBounds } from '../server/shape-rotation.mjs';
import type { BoardObject } from './model';

type Scene = readonly BoardObject[];
const layerOf = (object: BoardObject) => object.layer ?? 0;
/** Une zone se peint toujours derrière le contenu. */
const band = (object: BoardObject) => object.type === 'frame' ? 0 : 1;

/** Ces objets du fond vers le devant, comme le tableau les montre, et non dans l’ordre où ils ont été choisis. `scene` : ordre de création. */
export function painted(selection: readonly BoardObject[], scene: Scene): BoardObject[] {
  const place = new Map(scene.map((object, index) => [object.id, index]));
  const rank = (object: BoardObject) => place.get(object.id) ?? Infinity;
  return [...selection].sort((a, b) => band(a) - band(b) || layerOf(a) - layerOf(b) || (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
}

type Box = ReturnType<typeof rotatedShapeBounds>;
function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Rang à rendre aux objets retirés. Un objet remis est le dernier créé : à rang égal, il passerait devant tout. Il prend donc un rang entre ce
 * qu’il couvrait et ce qui le couvrait. Quand les deux ont le même rang, ce qui le couvrait monte un peu : `raised`, à écrire avec le retour.
 * Seul compte ce qui le touche ; le reste ne se voit pas. `order` : l’ordre où recréer les objets.
 */
export function returnRanks(scene: Scene, removed: ReadonlySet<string>) {
  const ordered = painted(scene, scene);
  const layers = new Map<string, number>(), raised = new Map<string, number>();
  const boxes = new Map<string, Box>();
  const boxOf = (object: BoardObject) => { let box = boxes.get(object.id); if (!box) { box = rotatedShapeBounds(object); boxes.set(object.id, box); } return box; };
  const now = (object: BoardObject) => layers.get(object.id) ?? raised.get(object.id) ?? layerOf(object);
  for (const [index, object] of ordered.entries()) {
    if (!removed.has(object.id)) continue;
    const beside = (other: BoardObject) => band(other) === band(object) && overlaps(boxOf(other), boxOf(object));
    const under = ordered.slice(0, index).filter(beside);
    const over = ordered.slice(index + 1).filter(other => !removed.has(other.id) && beside(other));
    const own = layerOf(object);
    const floor = under.length ? Math.max(...under.map(now)) : -Infinity;
    const ceiling = over.length ? Math.min(...over.map(now)) : Infinity;
    if (own >= floor && own < ceiling) continue;
    if (floor < ceiling) { layers.set(object.id, floor === -Infinity ? ceiling - 1 : ceiling === Infinity ? floor : (floor + ceiling) / 2); continue; }
    // Serré entre deux objets de même rang : tout ce qui se tenait au-dessus, de proche en proche, monte sans dépasser le rang suivant.
    const lifted: BoardObject[] = [];
    for (const other of ordered.slice(index + 1)) {
      if (removed.has(other.id) || band(other) !== band(object) || now(other) !== ceiling) continue;
      if (beside(other) || lifted.some(below => overlaps(boxOf(below), boxOf(other)))) lifted.push(other);
      if (lifted.length > 50 || lifted.at(-1)?.locked) break;
    }
    if (lifted.length > 50 || lifted.some(({ locked }) => locked)) {
      // Trop d’objets à monter, ou un verrou : passer derrière ce qu’il couvrait se voit moins que de tout cacher.
      const below = Math.max(...ordered.map(now).filter(layer => layer < ceiling), ceiling - 1);
      layers.set(object.id, (below + ceiling) / 2);
      continue;
    }
    const next = Math.min(...ordered.map(now).filter(layer => layer > ceiling), ceiling + 1);
    layers.set(object.id, floor);
    for (const other of lifted) raised.set(other.id, (ceiling + next) / 2);
  }
  return { layers, raised, order: ordered.filter(({ id }) => removed.has(id)).map(({ id }) => id) };
}

/** Les créations d’une annulation, du fond vers le devant, chaque objet après celui dont il dépend ; le reste garde sa place. */
export function returningInOrder<T extends { kind: string; object?: { id: string } }>(bodies: readonly T[], order: readonly string[]): T[] {
  const place = new Map(order.map((id, index) => [id, index]));
  const creations = bodies.filter(({ kind }) => kind === 'create').sort((a, b) => (place.get(a.object!.id) ?? 0) - (place.get(b.object!.id) ?? 0));
  const byId = new Map(creations.map(body => [body.object!.id, body]));
  const done = new Set<T>(), sorted: T[] = [];
  const add = (body: T) => {
    if (done.has(body)) return;
    done.add(body);
    const needs = body.object as Partial<BoardObject>;
    for (const id of [needs.frameParentId, needs.mindMapParentId, needs.fromId, needs.toId, needs.cardMirrorOf, needs.prototypeTargetId]) {
      const parent = id ? byId.get(id) : undefined;
      if (parent) add(parent);
    }
    sorted.push(body);
  };
  creations.forEach(add);
  return bodies.map(body => body.kind === 'create' ? sorted.shift()! : body);
}
