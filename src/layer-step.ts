import type { BoardObject } from './model';

export type LayerStepGuard = {
  objectId: string; neighborId: string; direction: 1 | -1;
  observedRevision: number; originRevision: number;
  /** Dernier voisin d’un bloc tenu par un groupe ou une carte mentale, d’où repart l’annulation. */
  lastId?: string;
};
type Rank = { objectId: string; patch: { layer: number } };
export type LayerStep = { guard: LayerStepGuard; changes: Rank[] };

const limit = 1e8;
const batchLimit = 200;

function independent(object: BoardObject) {
  return !object.groupId && !object.mindMapParentId && object.opacity !== 0;
}

// Work in the direction of the move. Stable sorting makes creation order the tie breaker.
function cross(ordered: BoardObject[], index: number, run: number, direction: 1 | -1, creation: Map<string, number>,
  editable: (object: BoardObject) => boolean): Rank[] | undefined {
  const moving = ordered[index];
  const crossed = ordered[index + direction * run];
  const rank = (object: BoardObject) => direction * (object.layer ?? 0);
  const precedes = (a: BoardObject, b: BoardObject) => direction * (creation.get(a.id)! - creation.get(b.id)!) < 0;
  const lower = rank(crossed);
  if (!editable(moving)) return;
  const block = [moving];
  for (let size = 1; size <= batchLimit; size++) {
    const next = ordered[index + direction * (size + run)];
    const upper = next ? rank(next) : Math.min(limit, lower + size + 1);
    if (size === 1 || upper > lower) {
      // Prefer a gap. Adjacent floating-point ranks may only admit ties at the endpoints.
      const spacing = (upper - lower) / (size + 1);
      const values = block.map((_, i) => lower + (i + 1) * spacing);
      const fits = () => values.every((value, i) => {
        const previous = i ? values[i - 1] : lower;
        return value > previous || (value === previous && precedes(i ? block[i - 1] : crossed, block[i]));
      }) && (values[size - 1] < upper || (values[size - 1] === upper && (!next || precedes(block[size - 1], next))));
      if (!fits()) {
        // Keep the longest prefix in creation order at the lower endpoint, then try the upper one.
        let split = 0;
        while (split < size && precedes(split ? block[split - 1] : crossed, block[split])) split++;
        values.fill(lower, 0, split).fill(upper, split);
      }
      if (fits()) return block.flatMap((object, i) => values[i] === rank(object) ? []
        : [{ objectId: object.id, patch: { layer: direction * values[i] } }]);
    }
    if (!next || !editable(next)) break;
    block.push(next);
  }
}

// Input is the board's creation order, like the array sorted by the canvas.
export function layerSteps(objects: readonly BoardObject[], target: BoardObject, revision: number,
  excluded: (object: BoardObject) => boolean = () => false) {
  const editable = (object: BoardObject) => independent(object) && !object.locked && !excluded(object);
  if (!editable(target)) return {};
  const creation = new Map<string, number>();
  const ordered = objects.filter((object, i) => {
    if ((object.type === 'frame') !== (target.type === 'frame')) return false;
    creation.set(object.id, i);
    return true;
  }).sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
  const index = ordered.findIndex(object => object.id === target.id);
  if (index < 0) return {};
  function plan(direction: 1 | -1): LayerStep | undefined {
    const neighbor = ordered[index + direction];
    if (!neighbor || neighbor.opacity === 0 || excluded(neighbor)) return;
    // Des voisins pris dans un groupe ou une carte mentale se passent d’un bloc, sans changer de rang : `checkLayerStepOrder` fait de même.
    let run = 1;
    if (!independent(neighbor)) while (run < batchLimit) {
      const next = ordered[index + direction * (run + 1)];
      if (!next || independent(next) || next.opacity === 0 || excluded(next)) break;
      run++;
    }
    let changes = cross(ordered, index, run, direction, creation, editable);
    if (changes?.length !== 1 && run === 1) {
      const opposite = cross(ordered, index + direction, 1, direction === 1 ? -1 : 1, creation, editable);
      if (opposite && (!changes || opposite.length < changes.length)) changes = opposite;
    }
    // At opposite numeric limits there may only be space inside the pair itself.
    if ((!changes || changes.length > 2) && editable(neighbor)) {
      const first = target.layer ?? 0;
      const last = neighbor.layer ?? 0;
      const step = (last - first) / 3;
      const a = first + step;
      const b = last - step;
      if (direction * (a - first) > 0 && direction * (b - a) > 0 && direction * (last - b) > 0) {
        changes = [{ objectId: target.id, patch: { layer: b } }, { objectId: neighbor.id, patch: { layer: a } }];
      }
    }
    if (!changes) return;
    return { guard: { objectId: target.id, neighborId: neighbor.id, direction,
      observedRevision: revision, originRevision: revision, ...(run > 1 && { lastId: ordered[index + direction * run].id }) }, changes };
  }
  return { forward: plan(1), backward: plan(-1) };
}
