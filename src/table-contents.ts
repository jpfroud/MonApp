import { rotatedShapeBounds, rotateShapePoint } from '../server/shape-rotation.mjs';
import type { AreaScene, AreaUnit } from './frame-layout';
import type { BoardObject, Point } from './model';

// Un objet appartient au tableau sur lequel il est posé : rien n’est enregistré, sa place suffit.

type Box = { x: number; y: number; w: number; h: number };

/** Point du canevas ramené dans le repère d’un tableau tourné. */
export const tablePoint = (table: BoardObject, point: Point): Point => rotateShapePoint(table, point, true);
export const centerOf = ({ x, y, w, h }: Box): Point => ({ x: x + w / 2, y: y + h / 2 });
const inside = ({ x, y, w, h }: Box, point: Point) => point.x >= x && point.x < x + w && point.y >= y && point.y < y + h;

type Tables = { place: ReadonlyMap<string, number>; tables: readonly BoardObject[] };
const ranked = new WeakMap<AreaScene, Tables>();
/** Tableaux de la scène, celui du dessus d’abord. */
function tablesOf(scene: AreaScene): Tables {
  const found = ranked.get(scene);
  if (found) return found;
  const place = new Map<string, number>(), tables: BoardObject[] = [];
  for (const object of scene.objects.values()) { place.set(object.id, place.size); if (object.type === 'table') tables.push(object); }
  const rank = { place, tables: tables.sort((first, second) => above(place, second, first)) };
  ranked.set(scene, rank);
  return rank;
}
const above = (place: ReadonlyMap<string, number>, first: BoardObject, second: BoardObject) =>
  (first.layer ?? 0) - (second.layer ?? 0) || (place.get(first.id) ?? Infinity) - (place.get(second.id) ?? Infinity);

/** Tableau du dessus qui recevrait ces objets, leur centre posé là. */
export function tableUnder(scene: AreaScene, members: readonly BoardObject[], center: Point): BoardObject | undefined {
  const { place, tables } = tablesOf(scene);
  return tables.find(table => members.every(member => member !== table && above(place, member, table) > 0) && inside(table, tablePoint(table, center)));
}

/**
 * Tableaux où arrivent les objets déplacés à ces places, et le niveau de ceux qui passeraient derrière. Un groupe ou un croquis monte d’un
 * bloc et garde son ordre, avec les liaisons qu’il tient aux deux bouts. Restent à leur niveau : une zone, un tableau, et ce qu’ils emportent.
 */
export function landingOnTables(scene: AreaScene, places: ReadonlyMap<string, Partial<Point>>) {
  const landings: { table: BoardObject; center: Point }[] = [], layers = new Map<string, number>();
  const { place, tables } = tablesOf(scene);
  if (!tables.length) return { landings, layers };
  const units = new Set([...places.keys()].flatMap(id => scene.unitOf.get(id) ?? []));
  const landed = new Map<string, BoardObject>();
  for (const unit of units) {
    if (!unit.box || unit.pieces || unit.frames.length || !unit.eligible || unit.parentId && places.has(unit.parentId) || unit.members.some(member => member.type === 'table')) continue;
    const moved = unit.members.find(member => places.has(member.id));
    if (!moved) continue;
    const center = centerOf(unit.box), carrier = tableUnder(scene, unit.members, center);
    if (carrier && places.has(carrier.id)) continue;
    const to = places.get(moved.id)!;
    center.x += (to.x ?? moved.x) - moved.x;
    center.y += (to.y ?? moved.y) - moved.y;
    const table = tableUnder(scene, [], center);
    if (!table || places.has(table.id)) continue;
    landings.push({ table, center });
    for (const member of unit.members) landed.set(member.id, table);
    if (unit.members.every(member => above(place, member, table) > 0)) continue;
    const rise = (table.layer ?? 0) + 1 - Math.min(...unit.members.map(member => member.layer ?? 0));
    for (const member of unit.members) layers.set(member.id, (member.layer ?? 0) + rise);
  }
  if (landed.size > 1) for (const link of scene.objects.values()) {
    if (link.type !== 'connector' && link.type !== 'line' || link.locked || !link.fromId || !link.toId || layers.has(link.id)) continue;
    const table = landed.get(link.fromId);
    if (table && landed.has(link.toId) && above(place, link, table) < 0) layers.set(link.id, (table.layer ?? 0) + 1);
  }
  return { landings, layers };
}

const known = new WeakMap<AreaScene, Map<string, AreaUnit[]>>();

/**
 * Objets posés sur chaque tableau : ceux dont le centre tombe dessus et qui se dessinent après lui. Entre deux tableaux superposés, celui
 * du dessus. Restent libres : une zone, une liaison tenue aux deux bouts, un nœud de carte mentale, un post-it rangé dans une grille.
 */
export function tableContents(scene: AreaScene): ReadonlyMap<string, readonly AreaUnit[]> {
  const found = known.get(scene);
  if (found) return found;
  const contents = new Map<string, AreaUnit[]>();
  known.set(scene, contents);
  if (!tablesOf(scene).tables.length) return contents;
  for (const unit of scene.units) {
    if (!unit.box || unit.pieces || unit.frames.length || !unit.eligible && !unit.covered) continue;
    const table = tableUnder(scene, unit.members, centerOf(unit.box));
    if (!table || unit.parentId && unit.parentId !== table.frameParentId && scene.objects.get(unit.parentId)?.gridArea) continue;
    const list = contents.get(table.id);
    if (list) list.push(unit);
    else contents.set(table.id, [unit]);
  }
  return contents;
}

/** La sélection et ce qui est posé sur ses tableaux, dans l’ordre du plan ; une liaison dont les deux bouts en sont la suit. */
export function withTableContents(scene: AreaScene, selection: readonly BoardObject[]): BoardObject[] {
  const contents = tableContents(scene);
  const ids = new Set(selection.map(object => object.id));
  const before = ids.size;
  for (const id of ids) for (const unit of contents.get(id) ?? []) for (const object of unit.objects) ids.add(object.id);
  if (ids.size === before) return [...selection];
  for (const object of scene.objects.values()) {
    if ((object.type === 'connector' || object.type === 'line') && object.fromId && object.toId && ids.has(object.fromId) && ids.has(object.toId)) ids.add(object.id);
  }
  return [...scene.objects.values()].filter(object => ids.has(object.id));
}

/**
 * Tableaux supprimés sans leurs objets : recréés après eux, ils passeraient devant. Chacun revient un niveau plus bas ou, si un objet du
 * dessous le cacherait alors, à son niveau : ce sont ses objets qui remontent.
 */
export function layersUnderContents(scene: AreaScene, removed: ReadonlySet<string>) {
  const layers = new Map<string, number>(), raised: string[] = [];
  for (const [id, units] of tableContents(scene)) {
    const kept = removed.has(id) ? units.flatMap(unit => unit.members.filter(member => !removed.has(member.id))) : [];
    if (!kept.length) continue;
    const table = scene.objects.get(id)!, { place } = tablesOf(scene), box = rotatedShapeBounds(table);
    const under = Math.min(table.layer ?? 0, Math.min(...kept.map(member => member.layer ?? 0)) - 1);
    const buried = [...scene.objects.values()].some(object => object !== table && (object.layer ?? 0) > under && above(place, object, table) < 0
      && object.x < box.x + box.w && object.x + object.w > box.x && object.y < box.y + box.h && object.y + object.h > box.y);
    if (buried) raised.push(...kept.filter(member => !member.locked).map(member => member.id));
    else layers.set(id, under);
  }
  return { layers, raised };
}

/** Ces places, et celle de ce qui est posé sur chaque tableau qu’elles déplacent. Un objet qui a déjà sa place la garde. */
export function carriedPlaces(scene: AreaScene, places: ReadonlyMap<string, Partial<Box>>): ReadonlyMap<string, Partial<Box>> {
  const contents = tableContents(scene);
  const carried = new Map(places);
  for (const [id, place] of places) {
    const table = scene.objects.get(id);
    const dx = (place.x ?? table?.x ?? 0) - (table?.x ?? 0), dy = (place.y ?? table?.y ?? 0) - (table?.y ?? 0);
    if (!dx && !dy) continue;
    for (const unit of contents.get(id) ?? []) for (const object of unit.objects) {
      if (!carried.has(object.id)) carried.set(object.id, { x: object.x + dx, y: object.y + dy });
    }
  }
  return carried.size === places.size ? places : carried;
}
