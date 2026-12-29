import { richTextHighlights } from './board-rich-text.mjs';
import { drawingLookFields } from './drawing-looks.mjs';

/**
 * Une copie de plus de 200 objets avec une grille, un tableau ou une mise en forme part d’un bloc, par une pose de contenu. `apart` : ceux
 * de ses objets que le serveur écrit un par un ; le reste s’écrit par ensembles, bien plus vite.
 */
export const largeSceneLimits = Object.freeze({ ordinary: 200, objects: 600, apart: 60 });

const plainTypes = new Set(['sticky', 'text', 'rect', 'ellipse', 'line', 'arrow', 'connector', 'pen']);
/**
 * Champs que writeOperation range sans rien vérifier au-delà de l’état commun du tableau. Un champ absent d’ici, nouveau compris, renvoie
 * l’objet sur le chemin ordinaire : zone parente, grille, carte, dépendance, carte mentale, prototype, verrou, fichier.
 */
const plainFields = new Set(['id', 'type', 'x', 'y', 'w', 'h', 'text', 'tags', 'groupId', 'fromId', 'toId', 'linkUrl', 'stickySketch',
  'color', 'fill', 'stroke', 'strokeWidth', 'opacity', 'textColor', 'fontSize', 'fontWeight', 'fontStyle', 'textAlign', 'shape', 'rotation', 'rotationActive', 'turned',
  'layer', 'points', 'lineRoute', 'lineAnchors', 'linePattern', 'lineStartArrow', 'lineEndArrow', 'labelPosition', ...drawingLookFields]);

/** Rien dans cet objet ne demande plus que les contrôles communs à toute la pose. */
export const isPlainObject = object => plainTypes.has(object.type) && Object.keys(object).every(field => plainFields.has(field));
/** Naître dans une zone de la même pose ne demande rien de plus : la hiérarchie entière est déjà vérifiée. */
export const withoutArea = ({ frameParentId, ...object }) => object;

/** Combien de ces objets s’écrivent un par un. Un champ vide compte pour absent, sauf la racine d’une carte mentale. */
export function objectsApart(objects, textFormats = []) {
  const ids = new Set(objects.map(({ id }) => id));
  const highlighted = new Set(textFormats.flatMap(({ objectId, format }) => richTextHighlights(format).length ? [objectId] : []));
  return objects.filter(object => {
    const bare = Object.fromEntries(Object.entries(withoutArea(object)).filter(([field, value]) => value != null && value !== false || field === 'mindMapParentId' && value === null));
    return object.frameParentId != null && !ids.has(object.frameParentId) || highlighted.has(object.id) || !isPlainObject(bare);
  }).length;
}
