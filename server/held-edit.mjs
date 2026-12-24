import { invalid, operationInput } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const heldEditBatchType = 'op-batch-held-edit';
export const heldEditLimit = 200;

const isMove = ({ patch, expectedFrameLayout, ...operation }) => Object.keys(operation).length === 3 && Boolean(expectedFrameLayout)
  && Object.keys(expectedFrameLayout).length === 3 && Object.keys(patch).length > 0 && Object.keys(patch).every(field => field === 'x' || field === 'y');

/**
 * Une personne qui anime déplace ou retire des objets sans lever leur verrou, ou annule ce geste. Un seul genre d’opération par lot, et
 * aucune ne change le verrou lui-même : l’objet reste verrouillé au même niveau pendant et après.
 */
export function heldEditInput(input) {
  const { operations: sent } = input;
  if (Object.keys(input).length !== 4 || !Array.isArray(sent) || !sent.length || sent.length > heldEditLimit) {
    throw invalid(phrase('Une action sur des objets verrouillés en accepte de 1 à {max}.', { max: heldEditLimit }));
  }
  const operations = Array.from(sent, item => operationInput(item));
  const [{ kind }] = operations;
  const objects = new Set(operations.map(({ object, objectId }) => object?.id ?? objectId));
  if (objects.size !== operations.length || new Set(operations.map(({ id }) => id)).size !== operations.length) {
    throw invalid('Une action sur des objets verrouillés exige des opérations et des objets distincts.');
  }
  if (operations.some(operation => operation.kind !== kind || kind === 'update' && !isMove(operation)
    || kind === 'delete' && Object.keys(operation).length !== 3)) {
    throw invalid('Une action sur des objets verrouillés les déplace, les supprime ou les rétablit.');
  }
  return operations;
}
