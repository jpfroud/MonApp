import { coordinate, identifier, invalid, isRecord } from './validation.mjs';

const pointPattern = /^canvas-point_(0|-?[1-9]\d{0,8})_(0|-?[1-9]\d{0,8})$/;
const pointLimit = 1e8;
const integer = value => Math.round(coordinate(value, pointLimit)) + 0;

// Un point libre tient dans `comments.object_id`, colonne sans clé étrangère : la version précédente le conserve et sait y répondre.
export function encodeCommentPoint(position) {
  if (!isRecord(position) || Object.keys(position).length !== 2) throw invalid('Position du commentaire invalide.');
  return `canvas-point_${integer(position.x)}_${integer(position.y)}`;
}

export function decodeCommentPoint(place) {
  const match = typeof place === 'string' ? pointPattern.exec(place) : null;
  if (!match) return null;
  const x = Number(match[1]);
  const y = Number(match[2]);
  return Math.abs(x) <= pointLimit && Math.abs(y) <= pointLimit ? { x, y } : null;
}

export function commentPlaceInput({ objectId, position }) {
  if (position != null) {
    if (objectId != null) throw invalid('Un commentaire se pose sur un objet ou à un point, pas les deux.');
    return encodeCommentPoint(position);
  }
  if (objectId == null) return null;
  const id = identifier(objectId);
  if (decodeCommentPoint(id)) throw invalid('Identifiant invalide.');
  return id;
}

export function commentMoveInput(place) {
  const next = isRecord(place) && Object.keys(place).length === 1 ? commentPlaceInput(place) : null;
  if (next === null) throw invalid('Nouvelle place du commentaire invalide.');
  return next;
}

export function commentPlaceSummary(place) {
  const position = decodeCommentPoint(place);
  return position ? { objectId: null, position } : { objectId: place };
}
