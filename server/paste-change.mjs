import { invalid, operationInput, RequestError } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const pasteChangeBatchType = 'op-batch-paste-change';
/** Cent post-it au plus à retirer et cent paragraphes au plus à poser, ou l’inverse. */
export const pasteChangeLimit = 200;

const pastedTypes = new Set(['sticky', 'text', 'table']);

export const pasteFormChanged = () => new RequestError(409, 'paste_form_changed',
  'Le collage a changé, ou porte un lien, un commentaire, une réaction, un vote ou une étape de présentation. Rien n’a été remplacé.');

export const pasteChangePrivateWorkshop = () => new RequestError(409, 'paste_change_private_workshop',
  'Terminez le mode privé avant de changer la forme du collage.');

/** Un des objets a-t-il sa place dans le plan de présentation ? `CROSS JOIN` : le plan est lu une seule fois, pas une fois par objet. */
export const outlinedObjectQuery = `SELECT 1 FROM board_presentation_outlines outline JOIN json_each(outline.steps) step
  CROSS JOIN board_objects object ON object.board_id = outline.board_id AND object.id = json_extract(step.value, '$.id')
    AND object.created_revision = json_extract(step.value, '$.generation') AND object.deleted = 0
  WHERE outline.board_id = ? AND object.id IN (SELECT value FROM json_each(?)) LIMIT 1`;

export function requirePastedType({ type }) {
  if (!pastedTypes.has(type)) throw invalid('Un collage se change entre des post-it, des textes et un tableau.');
}

// Un seul geste retire un collage et pose le même texte sous une autre forme, ou revient à la forme précédente.
// `observedRevision` est la dernière révision vue par l’auteur : tout ce qui a changé depuis fait refuser le remplacement.
export function pasteChangeInput(input) {
  const { observedRevision, operations: sent } = input;
  if (Object.keys(input).length !== 5 || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
    throw invalid('Indiquez la révision observée pour changer la forme du collage.');
  }
  if (!Array.isArray(sent) || sent.length < 2 || sent.length > pasteChangeLimit) {
    throw invalid(phrase('Changer la forme d’un collage accepte de 2 à {max} objets.', { max: pasteChangeLimit }));
  }
  const ids = new Set();
  const objects = new Set();
  const operations = Array.from(sent, item => {
    const operation = operationInput(item);
    if (operation.kind === 'create') requirePastedType(operation.object);
    else if (operation.kind !== 'delete' || Object.keys(operation).length !== 3) throw invalid('Changer la forme d’un collage retire puis crée des objets.');
    ids.add(operation.id);
    objects.add(operation.kind === 'create' ? operation.object.id : operation.objectId);
    return operation;
  });
  const created = operations.findIndex(({ kind }) => kind === 'create');
  if (created < 1 || operations.slice(created).some(({ kind }) => kind !== 'create')) {
    throw invalid('Changer la forme d’un collage retire d’abord l’ancienne, puis pose la nouvelle.');
  }
  if (ids.size !== operations.length || objects.size !== operations.length) {
    throw invalid('Changer la forme d’un collage exige des opérations et des objets distincts.');
  }
  return { operations, observedRevision };
}
