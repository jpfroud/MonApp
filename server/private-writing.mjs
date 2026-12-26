import { drawnAgain } from './private-object-style.mjs';
import { RequestError } from './validation.mjs';

/** Champs où une personne écrit. Une place, une taille, une couleur ou un rangement ne disent rien de ce qu’elle pense ; une étiquette simple reste permise, règle du registre d’étiquettes. */
const writtenFields = ['text', 'cardDescription', 'imageAlt', 'linkUrl', 'tableFields'];
const createdFields = ['text', 'cardDescription', 'imageAlt', 'linkUrl'];

const filled = value => value !== undefined && value !== null && value !== '';
const same = (left, right) => left === right || JSON.stringify(left ?? null) === JSON.stringify(right ?? null);

/** Ce que cette modification donnerait à lire de nouveau aux autres. Effacer n’en fait pas partie. */
export function writtenByUpdate(object, patch) {
  return writtenFields.some(field => Object.hasOwn(patch, field) && filled(patch[field]) && !same(patch[field], object[field]));
}

/** Image remplacée, ou dessin refait : ce que les autres verraient de nouveau. Un dessin agrandi reste le même. */
export const picturedByUpdate = (object, patch) => filled(patch.url) && patch.url !== object.url
  || Array.isArray(patch.points) && drawnAgain(object, { ...object, ...patch });

export const tablePrivateWorkshop = () => new RequestError(409, 'text_private_workshop',
  'Les tableaux se posent après le mode privé. Celui-ci n’a pas été montré aux autres.');

export const drawnPrivateWorkshop = () => new RequestError(409, 'text_private_workshop',
  'Le mode privé est en cours : ce dessin ne change pas de tracé avant la fin. Le changement n’a pas été montré aux autres.');

/** Croquis que l’objet retiré n’avait pas. */
export const addedSketch = (object, removed) => filled(object.stickySketch) && !same(object.stickySketch, removed?.stickySketch);

/** Textes d’un objet neuf ou rétabli, moins ceux de l’objet retiré qu’il remplace. */
export function writtenByCreation(object, removed) {
  const label = object.mindMapBranchLabel?.text;
  return [...createdFields.flatMap(field => filled(object[field]) && !same(object[field], removed?.[field]) ? [[field, object[field]]] : []),
    ...(filled(label) && label !== removed?.mindMapBranchLabel?.text ? [['mindMapBranchLabel.text', label]] : [])];
}

export const textPrivateWorkshop = () => new RequestError(409, 'text_private_workshop',
  'Le mode privé est en cours : ce texte n’a pas été montré aux autres. Enregistrez-le quand le mode privé sera terminé.');

/** Écrit pendant une manche, arrivé après elle : son auteur le croyait caché. À lui de choisir s’il se montre. */
export const latePrivateWriting = (code = 'text_private_workshop') => new RequestError(409, code,
  'Le mode privé est terminé : ce texte, écrit pendant qu’il durait, n’a pas été montré aux autres. Enregistrez-le de nouveau pour le montrer.');

/** Un message que sa page a marqué « écrit en privé » donne-t-il un texte à lire ? */
export const writesLate = ({ type, op, operations = [op] }) => type === 'op-rich-cell' || type === 'op-rich-text'
  || Array.isArray(operations) && operations.some(item => item?.kind === 'update' && item.patch
    // Un changement de style joint parfois le contenu tel que sa page l’a lu : il ne donne rien de nouveau à lire.
    && writtenByUpdate({ text: item.expectedText, tableFields: item.expectedTableFields?.fields }, item.patch));

export const preparedPrivateWorkshop = () => new RequestError(409, 'text_private_workshop',
  'Le mode privé est en cours : vos notes préparées restent privées. Révélez-les quand il sera terminé.');

export const imagePrivateWorkshop = () => new RequestError(409, 'text_private_workshop',
  'Les images se posent après le mode privé. Celle-ci n’a pas été montrée aux autres.');

export const coverPrivateWorkshop = () => new RequestError(409, 'cover_private_workshop', 'La couverture se choisit après le mode privé.');

export const filePrivateWorkshop = () => new RequestError(409, 'file_private_workshop',
  'Les fichiers s’ajoutent après le mode privé. Celui-ci n’a pas été montré aux autres.');

/** Seule règle qui dit si un texte non révélé peut se lire chez les autres. */
export const createWritingVisibility = ({ privateRound, hides }) => ({
  /** Aucun texte neuf ne part chez les autres pendant une manche privée. */
  open: boardId => !privateRound(boardId),
  /** Un texte d’un objet derrière un rideau non plus. */
  shown: (boardId, objectId) => !privateRound(boardId) && !hides(boardId, objectId),
});
