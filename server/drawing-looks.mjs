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
  terminator: 'rounded-rectangle', document: 'rectangle', documents: 'rectangle', 'internal-storage': 'rectangle', subprocess: 'rectangle',
  'manual-operation': 'trapezoid', 'manual-input': 'parallelogram', display: 'hexagon', 'off-page': 'rectangle', delay: 'rounded-rectangle',
  or: 'ellipse', junction: 'ellipse', merge: 'triangle', sort: 'diamond', collate: 'diamond', 'stored-data': 'rounded-rectangle', 'direct-data': 'rounded-rectangle',
  brackets: 'rectangle', braces: 'rectangle',
  // Une flèche dans le mauvais sens tromperait : seule celle qui va vers la droite garde une flèche.
  'arrow-left': 'rectangle', 'arrow-up': 'rectangle', 'arrow-down': 'rectangle', 'arrow-both': 'rectangle', 'arrow-up-down': 'rectangle',
  'arrow-turn': 'rectangle', 'arrow-return': 'rectangle', 'arrow-tag': 'block-arrow',
  ribbon: 'rectangle', 'banner-wave': 'rectangle', 'banner-notched': 'rectangle',
});

export const lineLookFields = Object.freeze(['startTip', 'endTip', 'dashGap', 'bend', 'handRoute']);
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

/** Segments intermédiaires d’un tracé façonné : bien plus qu’une main n’en fait, assez peu pour rester lisible. */
export const handRouteTurnLimit = 16;

/**
 * Tracé façonné à la main. `from` et `to` placent l’attache le long de son côté, de 0 à 1 (0,5 sans eux). `axis` donne la direction du premier
 * segment, `turns` la place de chaque segment intermédiaire : une part du chemin entre les deux bouts, puis un écart.
 */
export function shownHandRoute(object) {
  return object.handRoute && (!object.fromId || object.fromId !== object.toId) ? object.handRoute : undefined;
}

/** Coordonnées des segments intermédiaires entre ces deux bouts : ce qu’un tracé façonné peut occuper en plus d’eux. */
export function handRouteReach(object, start, end) {
  const { axis, turns } = object.lineRoute === 'elbow' && shownHandRoute(object) || {};
  const reach = { x: [], y: [] };
  for (const [index, [share, offset]] of (turns ?? []).entries()) {
    const fixed = axis === 'x' === (index % 2 === 0) ? 'x' : 'y';
    reach[fixed].push(start[fixed] + (end[fixed] - start[fixed]) * share + offset);
  }
  return reach;
}

/** Un champ remis à zéro voyage à `null` et ne se garde pas. */
export function omitEmptyLooks(object) {
  for (const field of drawingLookFields) if (object[field] === null) delete object[field];
  return object;
}
