import { shapeRotationDegrees } from './shape-rotation.mjs';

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
 * segment, `turns` la place de chaque segment intermédiaire : une part du chemin entre les deux bouts, puis un écart. `quarters` : quarts de tour
 * de l’objet de départ et de celui d’arrivée quand on l’a façonné, absents si aucun n’était tourné.
 */
export function shownHandRoute(object) {
  return object.handRoute && (!object.fromId || object.fromId !== object.toId) ? object.handRoute : undefined;
}

/** Quart de tour le plus proche de l’angle d’un objet, de 0 à 3 ; 0 pour un bout libre. */
export function quarterOf(node) {
  return node ? (Math.floor(shapeRotationDegrees(node) / 90 + .5) % 4 + 4) % 4 : 0;
}

/** Le même tracé, tourné de ce nombre de quarts de tour. */
export function quarterTurned(route, quarters) {
  const { axis, turns } = route;
  const turn = (quarters % 4 + 4) % 4;
  if (!axis || !turns || !turn) return route;
  const signs = { x: turn < 2 ? 1 : -1, y: turn === 3 ? 1 : -1 };
  return { ...route, axis: turn % 2 ? axis === 'x' ? 'y' : 'x' : axis, turns: turns.map(([share, offset], index) =>
    [share, offset * signs[axis === 'x' === (index % 2 === 0) ? 'x' : 'y'] || 0]) };
}

/** Tracé façonné, tourné comme ses objets depuis qu’on l’a façonné. Deux objets tournés différemment le laissent dans son sens. */
export function turnedHandRoute(object, from, to) {
  const route = shownHandRoute(object);
  if (!route?.turns) return route;
  const [first, second] = route.quarters ?? [0, 0];
  const turns = [from && quarterOf(from) - first, to && quarterOf(to) - second].flatMap(turn => turn === undefined ? [] : [(turn + 4) % 4]);
  return turns.length && turns.every(turn => turn === turns[0]) ? quarterTurned(route, turns[0]) : route;
}

/** Coordonnées des segments intermédiaires entre ces deux bouts : ce qu’un tracé façonné peut occuper en plus d’eux. */
export function handRouteReach(object, start, end, from, to) {
  const { axis, turns } = object.lineRoute === 'elbow' && turnedHandRoute(object, from, to) || {};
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
