import { atomicUpdateOperations, identifier, invalid, requireRecord, RequestError } from './validation.mjs';

export const layerStepBatchType = 'op-batch-layer-step';
/** Voisins passés d’un bloc, au plus : la même borne que la page. */
const layerStepLimit = 200;
export const layerStepChanged = () => new RequestError(409, 'layer_step_changed',
  'Le tableau a changé. Vérifiez l’ordre des objets avant de réessayer.');

export function layerStepBatchInput(input) {
  const guard = requireRecord(input.layerStep);
  const { objectId, neighborId, direction, observedRevision, originRevision } = guard;
  // `lastId` : dernier voisin d’un bloc tenu par un groupe ou une carte mentale, passé en une fois.
  const block = Object.hasOwn(guard, 'lastId');
  if (Object.keys(input).length !== 5 || Object.keys(guard).length !== (block ? 6 : 5)
    || block && [objectId, neighborId].includes(identifier(guard.lastId))
    || identifier(objectId) === identifier(neighborId) || ![1, -1].includes(direction)
    || !Number.isSafeInteger(observedRevision) || !Number.isSafeInteger(originRevision)
    || originRevision < 0 || originRevision > observedRevision) {
    throw invalid('Indiquez le voisin et la révision du tableau.');
  }
  const operations = atomicUpdateOperations(input.operations);
  if (new Set(operations.map(operation => operation.objectId)).size !== operations.length
    || operations.some(({ patch }, index) => Object.keys(input.operations[index]).length !== 4
      || Object.keys(requireRecord(input.operations[index].patch)).length !== 1 || !Object.hasOwn(patch, 'layer'))) {
    throw invalid('Le changement de niveau modifie uniquement le rang d’objets distincts.');
  }
  return { operations, guard };
}

// Snapshot order breaks ties exactly as on the canvas. Never trust a client's proposed relabeling.
export function checkLayerStepOrder(rows, { operations, guard }, held = () => false) {
  const { objectId, neighborId, direction } = guard;
  const ranks = new Map(operations.map(operation => [operation.objectId, operation.patch.layer]));
  const before = [...rows].sort((a, b) => a.layer - b.layer);
  const index = before.findIndex(object => object.id === objectId);
  const neighbor = index + direction;
  if (index < 0 || before[neighbor]?.id !== neighborId) throw layerStepChanged();
  const last = guard.lastId === undefined ? neighbor : before.findIndex(object => object.id === guard.lastId);
  if (last < 0 || direction * (last - neighbor) < 0 || Math.abs(last - index) > layerStepLimit) throw layerStepChanged();
  const crossed = before.slice(Math.min(neighbor, last), Math.max(neighbor, last) + 1);
  if (last !== neighbor && crossed.some(object => ranks.has(object.id) || !held(object.id))) throw layerStepChanged();
  const affected = new Set([objectId, ...crossed.map(object => object.id), ...ranks.keys()]);
  const start = before.findIndex(object => affected.has(object.id));
  if (start + affected.size > before.length || before.slice(start, start + affected.size)
    .some(object => !affected.has(object.id) || ranks.get(object.id) === object.layer)) throw layerStepChanged();
  before.splice(last, 0, before.splice(index, 1)[0]);
  const rank = object => ranks.get(object.id) ?? object.layer;
  const after = rows.sort((a, b) => rank(a) - rank(b));
  if (after.some((object, i) => object !== before[i])) throw layerStepChanged();
}
