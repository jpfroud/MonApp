import { identifier, invalid, isRecord, mindMapBranchLabelInput, requireRecord, RequestError } from './validation.mjs';
import { phrase } from './phrase.mjs';

const linkFields = ['mindMapParentId', 'mindMapBranchLabel'];
/** Niveaux remontés pour refuser une boucle : chaque rattachement les relit. */
export const mindMapDepthLimit = 200;
export const mindMapTooDeep = () => new RequestError(409, 'mind_map_depth', phrase('Une branche se rattache à {max} niveaux au plus.', { max: mindMapDepthLimit }));
const isNode = object => object?.type === 'rect' && object.mindMapParentId !== undefined;
const sameLabel = (first, second) => (first?.text ?? null) === (second?.text ?? null) && first?.labelPosition === second?.labelPosition;

/** Cette modification touche-t-elle le lien d’un nœud à son parent, ou ce qui y est écrit ? */
export const changesMindMapLink = patch => isRecord(patch) && linkFields.some(field => Object.hasOwn(patch, field));

/** Un seul champ à la fois, avec le parent ou l’étiquette que la page voyait. */
export function mindMapLinkOperationInput(input) {
  const { id, kind, objectId, patch, expectedMindMapLink } = requireRecord(input);
  const guard = requireRecord(expectedMindMapLink);
  const [field, ...others] = Object.keys(requireRecord(patch));
  const labels = field === 'mindMapBranchLabel';
  if (kind !== 'update' || others.length || !linkFields.includes(field) || Object.keys(input).length !== 5
    || Object.keys(guard).length !== (labels ? 3 : 2) || !Number.isSafeInteger(guard.observedRevision) || guard.observedRevision < 0
    || !Object.hasOwn(guard, 'parentId') || labels && !Object.hasOwn(guard, 'label')) throw invalid('Modification de la liaison de carte mentale invalide.');
  const node = identifier(objectId);
  const parent = value => value === null ? null : identifier(value);
  const parentId = parent(guard.parentId);
  const next = labels ? mindMapBranchLabelInput(patch.mindMapBranchLabel) : parent(patch.mindMapParentId);
  if (labels ? parentId === null : next === node || next === parentId) throw invalid('Modification de la liaison de carte mentale invalide.');
  return { id: identifier(id), kind, objectId: node, patch: { [field]: next },
    expectedMindMapLink: { observedRevision: guard.observedRevision, parentId, ...(labels && { label: mindMapBranchLabelInput(guard.label) }) } };
}

/**
 * Contrôles à l’écriture. `read` rend un objet présent avec sa révision de création ; `refuse` porte les refus communs du tableau.
 */
export function requireMindMapLink(operation, { object, createdRevision, boardRevision, read, parentOf, requireMutable, isLinked, privateRound, refuse }) {
  const { observedRevision, parentId, label } = operation.expectedMindMapLink;
  if (createdRevision > observedRevision || observedRevision > boardRevision) throw refuse.replaced();
  if (!isNode(object) || (object.mindMapParentId ?? null) !== parentId) throw refuse.changed();
  if (label !== undefined && !sameLabel(object.mindMapBranchLabel, label)) throw refuse.changed();
  // Détacher ôte l’étiquette et le style de la liaison : ceux qu’une autre personne vient d’écrire ne partent pas sans être vus.
  if (operation.patch.mindMapParentId === null && (object.mindMapBranchLabel || object.mindMapBranchStyle)) throw refuse.changed();
  // Une étiquette se lit : elle attend la fin du mode privé, comme tout texte.
  if (privateRound) throw refuse.privateRound();
  const nextId = operation.patch.mindMapParentId ?? null;
  const ends = [{ object, createdRevision }];
  for (const id of new Set([parentId, nextId])) {
    if (id === null) continue;
    const end = read(id);
    // Un ancien parent retiré n’empêche pas de choisir le suivant.
    if (!end && id === parentId && nextId !== null) continue;
    if (!end || !isNode(end.object) || end.createdRevision > observedRevision) throw refuse.replaced();
    ends.push(end);
  }
  for (const end of ends) {
    if (end.object.locked) throw new RequestError(409, 'object_locked', 'Un nœud de la liaison est verrouillé.');
    requireMutable(end.object.id);
    if (isLinked(end.object.id, end.createdRevision)) throw refuse.linkedCopy();
  }
  if (label !== undefined) return;
  let depth = 0;
  for (let id = nextId; id !== null; id = parentOf(id)) {
    if (id === object.id) throw new RequestError(409, 'mind_map_cycle', 'Une branche ne peut pas se rattacher à elle-même.');
    if (++depth > mindMapDepthLimit) throw mindMapTooDeep();
  }
}

/** Une racine n’a plus de liaison : son style et son étiquette partent avec elle. */
export function settleMindMapLink(node) {
  if (node.mindMapParentId === null) delete node.mindMapBranchStyle;
  if (node.mindMapParentId === null || node.mindMapBranchLabel === null) delete node.mindMapBranchLabel;
  return node;
}
