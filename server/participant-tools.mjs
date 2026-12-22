import { pictogramPrefix } from './pictogram-prefix.mjs';

/** Outils que l’animation peut retirer aux participants, dans l’ordre de la barre. */
export const participantTools = Object.freeze(
  ['sticky', 'text', 'shapes', 'icons', 'images', 'mindMaps', 'tables', 'drawing', 'content', 'library', 'import']);

const toolsByType = new Map([
  ['sticky', 'sticky'], ['text', 'text'], ['pen', 'drawing'], ['table', 'tables'], ['frame', 'tables'], ['video', 'import'],
  ...['ellipse', 'line', 'arrow', 'connector'].map(type => [type, 'shapes']),
  ...['card', 'document', 'code', 'chart'].map(type => [type, 'content']),
]);

const looksLikeIcon = url => typeof url === 'string' && url.startsWith(pictogramPrefix);

/**
 * Outil de la barre qui crée cet objet. Le serveur s’en sert pour refuser, l’interface pour masquer. L’interface se contente
 * de l’en-tête d’une icône ; le serveur passe `isIcon`, qui relit le dessin.
 */
export function creationTool(object, isIcon = looksLikeIcon) {
  if (object.type === 'rect') return Object.hasOwn(object, 'mindMapParentId') ? 'mindMaps' : 'shapes';
  if (object.type === 'image') return isIcon(object.url) ? 'icons' : 'images';
  return toolsByType.get(object.type);
}

const nodeShape = 'rounded-rectangle';

/** Tous les outils qu’une création demande : un croquis dans un post-it demande aussi « Dessiner », un nœud d’une autre forme « Formes ». */
export function creationTools(object, tool = creationTool(object)) {
  if (tool === 'sticky' && object.stickySketch?.length) return [tool, 'drawing'];
  if (tool === 'mindMaps' && (object.shape ?? nodeShape) !== nodeShape) return [tool, 'shapes'];
  return tool ? [tool] : [];
}

/** Vrai si la liste nomme des outils connus, sans doublon. */
export function isHiddenToolList(value) {
  return Array.isArray(value) && value.length <= participantTools.length && value.every(tool => participantTools.includes(tool))
    && new Set(value).size === value.length;
}

/** Même liste dans l’ordre de la barre, pour comparer deux réglages. */
export function orderedTools(tools) {
  return participantTools.filter(tool => tools.includes(tool));
}

const sameValue = (first, second) => JSON.stringify(first ?? null) === JSON.stringify(second ?? null);

/**
 * Vrai si `object` remet ou double `source` : même outil, aucun de plus, et même tracé, croquis, image ou vidéo, que rien ne
 * permet de changer ensuite sans leur outil. Le texte et le style peuvent différer : un participant peut les modifier après coup.
 */
export function repeatsObject(object, source) {
  const shown = creationTools(source);
  return object.type === source.type && creationTool(object) === creationTool(source) && creationTools(object).every(tool => shown.includes(tool))
    && (object.type !== 'pen' || sameValue(object.points, source.points))
    && (!object.stickySketch?.length || sameValue(object.stickySketch, source.stickySketch))
    && (object.type !== 'image' || object.url === source.url)
    && (object.type !== 'video' || (object.attachmentId ?? null) === (source.attachmentId ?? null));
}

const copyPattern = /^copy:(.+):([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
const identifierLimit = 128;

/**
 * Identifiant d’une création qui double un objet du tableau. Il voyage avec la commande dans la file d’attente, les lots
 * et les reprises. Il n’accorde rien : le serveur relit l’objet nommé et compare.
 */
export function copyOperationId(sourceId, id) {
  const copy = `copy:${sourceId}:${id}`;
  return copy.length <= identifierLimit ? copy : id;
}

export function copySourceId(operationId) {
  return copyPattern.exec(operationId)?.[1];
}
