/** Types et champs ouverts aux invités. Le serveur les impose ; le navigateur s’en sert pour ne proposer que ce qui passera. */
import { drawingLookFields, lineLookFields } from './drawing-looks.mjs';

const geometry = ['x', 'y', 'w', 'h'];
const common = [...geometry, 'layer'];
const label = ['text', 'fontSize', 'fontWeight', 'fontStyle', 'textColor', 'textAlign'];
const shape = [...common, ...label, 'shape', 'figure', 'color', 'fill', 'stroke', 'strokeWidth'];
const line = [...common, ...label, 'points', 'fromId', 'toId', 'color', 'stroke', 'strokeWidth',
  'lineRoute', 'lineAnchors', 'linePattern', 'lineStartArrow', 'lineEndArrow', 'labelPosition', ...lineLookFields];

export const visitorGeometryFields = geometry;
/** La corbeille d’un tableau garde 100 objets : au-delà, une suppression ne s’annulerait plus en entier. */
export const visitorRemovalLimit = 100;
/** Réservés à l’option V13 sur un post-it existant. */
export const visitorStickyAppearanceFields = new Set(['tags', 'stroke', 'strokeWidth', 'shape']);

// Les étiquettes, la bordure et le format d’un post-it existant gardent leur propre commande, derrière son option.
export const visitorEditableFields = new Map(Object.entries({
  sticky: [...common, ...label, 'color', 'fill'],
  text: [...common, ...label],
  rect: shape,
  ellipse: shape,
  connector: line,
  line,
  arrow: line,
  pen: [...common, 'color', 'stroke', 'strokeWidth'],
  image: [...common, 'text', 'imageAlt', 'textColor'],
  frame: [...common, 'text', 'fontSize', 'fontWeight', 'color', 'fill', 'stroke', 'strokeWidth', 'linePattern', 'frameTitleHidden'],
  table: [...common, ...label, 'points', 'color', 'fill', 'stroke', 'strokeWidth'],
}).map(([type, fields]) => [type, new Set(fields)]));

const creationExtras = {
  sticky: ['shape', 'stroke', 'strokeWidth', 'tags'],
  rect: ['mindMapParentId'],
  pen: ['points', 'opacity'],
  // Titre à l’intérieur d’une zone neuve ; il ne change plus de place ensuite.
  frame: ['shape'],
  image: ['url', 'color', 'fill', 'stroke', 'strokeWidth', 'opacity'],
};
export const visitorCreationFields = new Map([...visitorEditableFields].map(([type, fields]) => [type, new Set([...fields, 'id', 'type',
  'frameParentId', 'groupId', 'rotation', 'rotationActive', 'turned', 'opacity', ...(creationExtras[type] ?? [])])]));

export const visitorRemovableFields = new Set(['layer', ...label, 'shape', 'color', 'fill', 'stroke', 'strokeWidth', 'points', 'fromId', 'toId',
  'lineRoute', 'lineAnchors', 'linePattern', 'lineStartArrow', 'lineEndArrow', 'labelPosition', 'imageAlt', 'frameTitleHidden', ...drawingLookFields]);

/** Objets dont le texte peut porter une mise en forme par passage. */
export const visitorFormattedTypes = new Set(['sticky', 'text', 'rect', 'ellipse']);

/**
 * Un dessin mis à l’échelle garde son tracé : autant de points, chacun suivant la largeur et la hauteur. C’est la seule écriture
 * d’un tracé existant ouverte à un invité ; redessiner reste refusé.
 */
export function scalesStroke({ type, w, h, points }, patch) {
  const next = patch.points;
  if (type !== 'pen' || !Array.isArray(points) || !Array.isArray(next) || next.length !== points.length || !(patch.w >= 0) || !(patch.h >= 0)) return false;
  const [across, down] = [w > 0 ? patch.w / w : 1, h > 0 ? patch.h / h : 1];
  // Réduit à presque rien, un trait perdrait son tracé, et l’agrandir permettrait d’en écrire un autre.
  if (w > 0 && patch.w < Math.min(w, 0.01) || h > 0 && patch.h < Math.min(h, 0.01)) return false;
  const [slackX, slackY] = [[w, patch.w], [h, patch.h]].map(sides => 1e-6 * Math.min(...sides.filter(side => side > 0), 1));
  return points.every(({ x, y }, index) => Math.abs(next[index].x - x * across) <= slackX * Math.max(1, across)
    && Math.abs(next[index].y - y * down) <= slackY * Math.max(1, down));
}
