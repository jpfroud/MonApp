import { invalid, operationInput, RequestError } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const strokeCutBatchType = 'op-batch-stroke-cut';
export const strokeCutLimit = 200;
// Un trait seul coupé en deux reste un seul dessin : ses morceaux forment un groupe.
const cutFields = new Set(['x', 'y', 'w', 'h', 'points', 'groupId']);

export const strokeCutChanged = () => new RequestError(409, 'stroke_cut_changed', 'Une autre personne vient de changer ce dessin. Reprenez la gomme.');

/**
 * Un passage de gomme raccourcit des traits, en retire et pose les morceaux restants, ou l’inverse pour l’annuler.
 * `observedRevision` est la dernière révision vue par l’auteur : sans cette comparaison, deux gommes sur le même trait en doubleraient les restes.
 */
export function strokeCutInput(input) {
  const { observedRevision, operations: sent } = input;
  if (Object.keys(input).length !== 5 || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
    throw invalid('Indiquez la révision observée pour gommer un trait.');
  }
  if (!Array.isArray(sent) || !sent.length || sent.length > strokeCutLimit) throw invalid(phrase('La gomme accepte jusqu’à {max} traits à la fois.', { max: strokeCutLimit }));
  const operations = Array.from(sent, item => {
    const operation = operationInput(item);
    const fits = operation.kind === 'create' ? operation.object.type === 'pen'
      : operation.kind === 'delete' ? Object.keys(operation).length === 3
        : operation.kind === 'update' && Object.keys(operation).length === 4 && Object.keys(operation.patch).every(field => cutFields.has(field));
    if (!fits) throw invalid('La gomme ne change que des traits.');
    return operation;
  });
  const objects = new Set(operations.map(({ object, objectId }) => object?.id ?? objectId));
  if (objects.size !== operations.length || new Set(operations.map(({ id }) => id)).size !== operations.length) {
    throw invalid('La gomme exige des opérations et des traits distincts.');
  }
  return { operations, observedRevision };
}
