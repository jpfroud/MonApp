import { tableWriteFields } from './table-followers.mjs';
import { invalid, operationInput } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const areaBatchType = 'op-batch-area';
export const areaBatchLimit = 600;

const layoutFields = new Set(['x', 'y', 'w', 'h', 'frameParentId']);
const isLayout = ({ patch, expectedFrameLayout, ...operation }) => Object.keys(operation).length === 3 && Boolean(expectedFrameLayout)
  && Object.keys(expectedFrameLayout).length === 3 && Object.keys(patch).every(field => layoutFields.has(field));

// Une liaison attachée à une cellule garde ses bouts et ses côtés dans quatre points, puis ses deux cellules : elle suit le rang qui se déplace.
const isRelink = ({ patch, expectedFrameLayout, ...operation }) => Array.isArray(patch.points) && [2, 4, 6].includes(patch.points.length)
  && isLayout({ ...operation, expectedFrameLayout, patch: Object.fromEntries(Object.entries(patch).filter(([field]) => field !== 'points')) });

/** Liaisons de ce lot dont la cellule change avec les rangs du tableau. Le serveur vérifie ensuite qu’elles y sont attachées. */
export const relinksOf = operations => operations.filter(operation => operation.kind === 'update' && operation.expectedFrameLayout && operation.patch.points !== undefined);

/** Écriture d’un tableau que ce lot réunit à la place des objets posés dessus. Le serveur vérifie ensuite qu’il s’agit bien d’un tableau. */
export function tableWriteOf(operations) {
  return operations.find(operation => operation.kind === 'update' && operation.expectedFrameLayout === undefined);
}

/** Un post-it retiré parce que son texte entre dans le tableau dit quel texte il portait : une correction arrivée entre-temps refuse le lot. */
function areaOperation(item, writesTable) {
  if (!writesTable || item?.kind !== 'delete' || !Object.hasOwn(item, 'expectedText')) return operationInput(item);
  const { expectedText, ...rest } = item;
  if (expectedText !== null && (typeof expectedText !== 'string' || expectedText.length > 8192)) throw invalid('Le texte attendu doit accompagner le retrait d’un post-it.');
  return { ...operationInput(rest), expectedText };
}

// Un seul geste peut créer, supprimer, déplacer ou redimensionner une zone et rattacher les objets concernés.
// Un lot qui ne fait que supprimer, ou que créer, porte aussi le contenu : la zone part et revient entière,
// et les post-it d’une grille partent et reviennent ensemble à leur place.
// Un tableau dont les rangs changent part avec les objets posés dessus : ils suivent leur cellule, s’en vont ou reviennent avec elle.
export function areaBatchOperations(input) {
  if (!Array.isArray(input) || input.length < 2 || input.length > areaBatchLimit) {
    throw invalid(phrase('Une action de zone accepte de 2 à {max} objets.', { max: areaBatchLimit }));
  }
  const [{ kind } = {}] = input;
  const whole = (kind === 'delete' || kind === 'create') && input.every(item => item?.kind === kind);
  if (whole && kind === 'create' && !input.some(item => item.object?.type === 'frame' || item.object?.type === 'table' || item.gridPlace !== undefined)) {
    throw invalid('Une action de zone doit rétablir une zone, un tableau ou un post-it d’une grille.');
  }
  const table = input.find(item => item?.kind === 'update' && item.expectedFrameLayout === undefined);
  const ids = new Set();
  const objects = new Set();
  return Array.from(input, item => {
    const operation = areaOperation(item, Boolean(table));
    const objectId = operation.kind === 'create' ? operation.object.id : operation.objectId;
    if (ids.has(operation.id) || objects.has(objectId)) throw invalid('Une action de zone exige des opérations et des objets distincts.');
    ids.add(operation.id);
    objects.add(objectId);
    if (operation.kind === 'create' && (table ? operation.object.type === 'frame' || operation.gridPlace !== undefined : !whole && operation.object.type !== 'frame')) {
      throw invalid('Une action de zone ne peut créer qu’une zone.');
    }
    if (operation.kind === 'update') {
      if (item === table ? Object.keys(operation.patch).some(field => !tableWriteFields.has(field)) : !isLayout(operation) && !(table && isRelink(operation))) throw invalid('Une action de zone modifie seulement la position, la taille et le rattachement.');
    }
    return operation;
  });
}
