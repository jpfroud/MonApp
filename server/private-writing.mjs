import { RequestError } from './validation.mjs';

/** Champs où une personne écrit. Une place, une taille, une couleur ou un rangement ne disent rien de ce qu’elle pense ; une étiquette simple reste permise, règle du registre d’étiquettes. */
const writtenFields = ['text', 'cardDescription', 'imageAlt', 'linkUrl', 'tableFields'];
/** À la création, le texte alternatif d’une image vient de son fichier et non d’une saisie. */
const createdFields = ['text', 'cardDescription', 'linkUrl'];

const filled = value => value !== undefined && value !== null && value !== '';
const same = (left, right) => left === right || JSON.stringify(left ?? null) === JSON.stringify(right ?? null);

/** Ce que cette modification donnerait à lire de nouveau aux autres. Effacer n’en fait pas partie. */
export function writtenByUpdate(object, patch) {
  return writtenFields.some(field => Object.hasOwn(patch, field) && filled(patch[field]) && !same(patch[field], object[field]));
}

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

/** Seule règle qui dit si un texte non révélé peut se lire chez les autres. */
export const createWritingVisibility = ({ privateRound, hides }) => ({
  /** Aucun texte neuf ne part chez les autres pendant une manche privée. */
  open: boardId => !privateRound(boardId),
  /** Un texte d’un objet derrière un rideau non plus. */
  shown: (boardId, objectId) => !privateRound(boardId) && !hides(boardId, objectId),
});
