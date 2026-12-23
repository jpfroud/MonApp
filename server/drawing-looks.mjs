/**
 * Formes, bouts, tirets et courbure ajoutés après coup. Chacun complète une valeur que les versions précédentes connaissent :
 * elles ignorent le champ et montrent cette valeur. Le champ ne compte que tant que la valeur l’accompagne encore.
 */

/** Bouts d’une liaison, en plus de la flèche : `lineStartArrow` ou `lineEndArrow` vaut alors `arrow`. */
export const lineTips = Object.freeze(['triangle', 'open-triangle', 'circle', 'diamond', 'bar']);

/** Silhouettes, et la forme que montre à leur place une version précédente. */
export const figureShapes = Object.freeze({
  cylinder: 'rectangle', cloud: 'ellipse',
  'bubble-round-left': 'ellipse', 'bubble-round-right': 'ellipse',
  'bubble-square-left': 'rounded-rectangle', 'bubble-square-right': 'rounded-rectangle',
  'bubble-thought-left': 'ellipse', 'bubble-thought-right': 'ellipse',
});

export const lineLookFields = Object.freeze(['startTip', 'endTip', 'dashGap', 'bend']);
export const drawingLookFields = Object.freeze([...lineLookFields, 'figure']);

/** Au-delà, une courbe quitterait la vue sans rien montrer d’utile. */
export const bendLimit = 20;

export function shownFigure(object) {
  if (!object.figure || object.type !== 'rect' && object.type !== 'ellipse') return undefined;
  return figureShapes[object.figure] === (object.shape ?? (object.type === 'ellipse' ? 'ellipse' : 'rounded-rectangle')) ? object.figure : undefined;
}

export function shownTip(object, end) {
  const [arrow, tip] = end === 'start' ? [object.lineStartArrow, object.startTip] : [object.lineEndArrow ?? (object.type === 'line' ? 'none' : 'arrow'), object.endTip];
  return arrow === 'arrow' ? tip ?? undefined : undefined;
}

export function shownBend(object) {
  return object.lineRoute === 'curve' && object.bend && (!object.fromId || object.fromId !== object.toId) ? object.bend : undefined;
}

/** Un champ remis à zéro voyage à `null` et ne se garde pas. */
export function omitEmptyLooks(object) {
  for (const field of drawingLookFields) if (object[field] === null) delete object[field];
  return object;
}
