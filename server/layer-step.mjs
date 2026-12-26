import { atomicUpdateOperations, identifier, invalid, requireRecord, RequestError } from './validation.mjs';

export const layerStepBatchType = 'op-batch-layer-step';
export const layerStepChanged = () => new RequestError(409, 'layer_step_changed',
  'Le tableau a changé. Vérifiez l’ordre des objets avant de réessayer.');

export function layerStepBatchInput(input) {
  const guard = requireRecord(input.layerStep);
  const { objectId, neighborId, direction, observedRevision, originRevision } = guard;
  if (Object.keys(input).length !== 5 || Object.keys(guard).length !== 5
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
export function checkLayerStepOrder(rows, { operations, guard }) {
  const { objectId, neighborId, direction } = guard;
  const ranks = new Map(operations.map(operation => [operation.objectId, operation.patch.layer]));
  const before = [...rows].sort((a, b) => a.layer - b.layer);
  const index = before.findIndex(object => object.id === objectId);
  const neighbor = index + direction;
  if (index < 0 || before[neighbor]?.id !== neighborId) throw layerStepChanged();
  const affected = new Set([objectId, neighborId, ...ranks.keys()]);
  const start = before.findIndex(object => affected.has(object.id));
  if (start + affected.size > before.length || before.slice(start, start + affected.size)
    .some(object => !affected.has(object.id) || ranks.get(object.id) === object.layer)) throw layerStepChanged();
  [before[index], before[neighbor]] = [before[neighbor], before[index]];
  const rank = object => ranks.get(object.id) ?? object.layer;
  const after = rows.sort((a, b) => rank(a) - rank(b));
  if (after.some((object, i) => object !== before[i])) throw layerStepChanged();
}
