import { shownFigure } from './drawing-looks.mjs';
import { boardObjectInput, coordinate, invalid, signature } from './validation.mjs';
import { say } from './phrase.mjs';

const stepWidth = 64;
const stepHeight = 44;
const clearance = 8;
const linkStyle = ['stroke', 'strokeWidth', 'opacity', 'lineAnchors', 'lineRoute', 'linePattern', 'dashGap', 'layer'];
const shapeFields = ['id', 'type', 'shape', 'x', 'y', 'w', 'h', 'rotation', 'locked', 'groupId', 'frameParentId', 'mindMapParentId'];
const connectorFields = [...shapeFields, ...linkStyle, 'fromId', 'toId', 'points', 'text', 'cardDependency',
  'lineStartArrow', 'lineEndArrow', 'startTip', 'endTip'];

function pick(object, fields) {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(object, key)).map(key => [key, object[key]]));
}

export function connectorRootObject(object) {
  return !object.groupId && !Object.hasOwn(object, 'mindMapParentId') && !object.rotation;
}

export function connectorRootShape(object) {
  return connectorRootObject(object) && object.w > 0 && object.h > 0
    && (object.type === 'ellipse' || (object.type === 'rect'
      && !shownFigure(object) && (!object.shape || object.shape === 'rectangle' || object.shape === 'rounded-rectangle')));
}

function center({ x, y, w, h }) {
  return { x: x + w / 2, y: y + h / 2 };
}

function slot(from, to) {
  const a = center(from);
  const b = center(to);
  if (a.x === b.x && a.y === b.y) return null;
  if (a.x !== b.x && a.y !== b.y) return null;
  const horizontal = a.y === b.y;
  const axis = horizontal ? 'x' : 'y';
  const size = horizontal ? 'w' : 'h';
  const direction = Math.sign(b[axis] - a[axis]);
  const start = a[axis] + direction * from[size] / 2;
  const end = b[axis] - direction * to[size] / 2;
  return { x: horizontal ? (start + end) / 2 : a.x, y: horizontal ? a.y : (start + end) / 2,
    fits: direction * (end - start) >= (horizontal ? stepWidth : stepHeight) + 2 * clearance };
}

export function connectorStepReason(connector, from, to) {
  if (connector?.type !== 'connector' || !from || !to || connector.fromId !== from.id
    || connector.toId !== to.id || from.id === to.id) return say('Choisissez un connecteur attaché à deux formes distinctes.');
  if (connector.locked || from.locked || to.locked) return say('Le connecteur ou une de ses formes est verrouillé.');
  if (!connectorRootObject(connector) || connector.cardDependency || !connectorRootShape(from) || !connectorRootShape(to)) {
    return say('Choisissez un connecteur et deux formes simples, hors d’un groupe ou d’une carte mentale.');
  }
  if (connector.text !== undefined && connector.text !== '') return say('Les connecteurs étiquetés ne peuvent pas encore recevoir une étape.');
  if ((connector.lineRoute ?? 'straight') !== 'straight' || (connector.points && ![2, 4].includes(connector.points.length))) {
    return say('L’insertion est disponible sur une liaison droite, sans coude ni courbe.');
  }
  const position = slot(from, to);
  if (!position) return say('Alignez horizontalement ou verticalement les centres des deux formes.');
  if (!position.fits) return say('Espacez les formes pour laisser de la place à l’étape.');
  try {
    coordinate(position.x - stepWidth / 2);
    coordinate(position.y - stepHeight / 2);
    const centers = [center(from), center(to)];
    for (const point of centers) {
      coordinate(Math.min(point.x, position.x));
      coordinate(Math.min(point.y, position.y));
      coordinate(Math.abs(point.x - position.x));
      coordinate(Math.abs(point.y - position.y));
    }
  } catch {
    return say('Le connecteur est trop proche des limites du tableau.');
  }
}

export function connectorStepEndpointAnchor(from, to) {
  return signature([pick(from, shapeFields), pick(to, shapeFields)]);
}

export function connectorStepAnchor(connector, from, to) {
  return signature([pick(connector, connectorFields), connectorStepEndpointAnchor(from, to)]);
}

export function connectorAttachmentBounds(start, end, keepPoints) {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return { x, y, w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y),
    ...(keepPoints && { points: [start, end].map(point => ({ x: point.x - x, y: point.y - y })) }) };
}

export function connectorStepPlan(connector, from, to, stepId, upstreamId, label = 'Étape') { // hors traduction : mot du tableau, donné par `boardWord`
  const reason = connectorStepReason(connector, from, to);
  if (reason) throw invalid(reason);
  const middle = slot(from, to);
  const step = boardObjectInput({ id: stepId, type: 'rect', shape: 'rectangle', x: middle.x - stepWidth / 2,
    y: middle.y - stepHeight / 2, w: stepWidth, h: stepHeight, text: label, fill: '#ffffff', stroke: '#33404b', strokeWidth: 2, textAlign: 'center' });
  const upstream = boardObjectInput({ id: upstreamId, type: 'connector', fromId: from.id, toId: stepId,
    ...connectorAttachmentBounds(center(from), middle, true), ...pick(connector, linkStyle), lineEndArrow: 'none',
    ...(connector.lineStartArrow !== undefined && { lineStartArrow: connector.lineStartArrow }), ...pick(connector, ['startTip']) });
  const redirect = { fromId: stepId, ...connectorAttachmentBounds(middle, center(to), Object.hasOwn(connector, 'points')),
    ...(connector.lineStartArrow !== undefined && connector.lineStartArrow !== 'none' && { lineStartArrow: 'none' }) };
  const restore = pick(connector, Object.keys(redirect));
  return { step, upstream, redirect, restore };
}
