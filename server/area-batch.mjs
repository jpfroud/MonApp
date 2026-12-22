import { invalid, operationInput } from './validation.mjs';

export const areaBatchType = 'op-batch-area';
export const areaBatchLimit = 600;

const layoutFields = new Set(['x', 'y', 'w', 'h', 'frameParentId']);

// Un seul geste peut créer, supprimer, déplacer ou redimensionner une zone et rattacher les objets concernés.
// Un lot qui ne fait que supprimer, ou que créer, porte aussi le contenu : la zone part et revient entière,
// et les post-it d’une grille partent et reviennent ensemble à leur place.
export function areaBatchOperations(input) {
  if (!Array.isArray(input) || input.length < 2 || input.length > areaBatchLimit) {
    throw invalid(`Une action de zone accepte de 2 à ${areaBatchLimit} objets.`);
  }
  const [{ kind } = {}] = input;
  const whole = (kind === 'delete' || kind === 'create') && input.every(item => item?.kind === kind);
  if (whole && kind === 'create' && !input.some(item => item.object?.type === 'frame' || item.gridPlace !== undefined)) {
    throw invalid('Une action de zone doit rétablir une zone ou un post-it d’une grille.');
  }
  const ids = new Set();
  const objects = new Set();
  return Array.from(input, item => {
    const operation = operationInput(item);
    const objectId = operation.kind === 'create' ? operation.object.id : operation.objectId;
    if (ids.has(operation.id) || objects.has(objectId)) throw invalid('Une action de zone exige des opérations et des objets distincts.');
    ids.add(operation.id);
    objects.add(objectId);
    if (operation.kind === 'create' && (!whole && operation.object.type !== 'frame' || operation.object.gridArea)) {
      throw invalid('Une action de zone ne peut créer qu’une zone libre.');
    }
    if (operation.kind === 'update') {
      const { patch, expectedFrameLayout } = operation;
      if (Object.keys(operation).length !== 5 || !expectedFrameLayout || Object.keys(expectedFrameLayout).length !== 3
        || Object.keys(patch).some(field => !layoutFields.has(field))) {
        throw invalid('Une action de zone modifie seulement la position, la taille et le rattachement.');
      }
    }
    return operation;
  });
}
