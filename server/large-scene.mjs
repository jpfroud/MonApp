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

/** Un champ vide ou faux ne demande rien : la page écrit « locked: false » sur chaque copie. Seule la racine d’une carte mentale se dit par « null ». */
const says = (field, value) => value != null && value !== false || field === 'mindMapParentId' && value === null;
/** Rien dans cet objet ne demande plus que les contrôles communs à toute la pose. */
export const isPlainObject = object => plainTypes.has(object.type) && Object.entries(object).every(([field, value]) => plainFields.has(field) || !says(field, value));
/** Naître dans une zone de la même pose ne demande rien de plus : la hiérarchie entière est déjà vérifiée. */
export const withoutArea = ({ frameParentId, ...object }) => object;

/** Combien de ces objets s’écrivent un par un, à première vue ; la pose recompte ce qu’elle écrit vraiment. */
export function objectsApart(objects, textFormats = []) {
  const ids = new Set(objects.map(({ id }) => id));
  const highlighted = new Set(textFormats.flatMap(({ objectId, format }) => richTextHighlights(format).length ? [objectId] : []));
  const byId = new Map(objects.map(object => [object.id, object]));
  // Une zone qui en rejoint une autre, déjà sur le tableau, emmène tout son contenu ; `depth` borne une boucle, refusée ailleurs.
  const joins = (object, depth = 0) => object?.frameParentId != null && depth < 64 && (!ids.has(object.frameParentId) || joins(byId.get(object.frameParentId), depth + 1));
  return objects.filter(object => joins(object) || highlighted.has(object.id) || !isPlainObject(withoutArea(object))).length;
}
