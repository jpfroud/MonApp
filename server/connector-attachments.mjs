import { connectorAttachmentBounds, connectorRootObject, connectorRootShape } from './connector-step-layout.mjs';
import { identifier, invalid, RequestError, requireRecord, signature } from './validation.mjs';

const shapeFields = ['id', 'type', 'shape', 'x', 'y', 'w', 'h', 'rotation', 'locked', 'groupId', 'frameParentId',
  'mindMapParentId', 'opacity', 'prototypeControl', 'prototypeTargetId', 'prototypeBranch'];
const placementFields = ['x', 'y', 'w', 'h', 'points'];

function pick(object, fields) {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(object, key)).map(key => [key, object[key]]));
}

export function connectorAttachmentInput(value) {
  const { action, requestId, draftScope, previousRequestId, connectorId, observedRevision, end, destinationId, anchor } = requireRecord(value);
  const base = { action, requestId: identifier(requestId), draftScope: identifier(draftScope) };
  if (action === 'reattach' && Object.keys(value).length === 8 && (end === 'from' || end === 'to')
    && Number.isSafeInteger(observedRevision) && observedRevision >= 0
    && typeof anchor === 'string' && anchor.length > 0 && anchor.length <= 4096) {
    return { ...base, connectorId: identifier(connectorId), observedRevision, end, destinationId: identifier(destinationId), anchor };
  }
  if ((action === 'undo' || action === 'redo') && Object.keys(value).length === 4) {
    return { ...base, previousRequestId: identifier(previousRequestId) };
  }
  throw invalid('La commande de reconnexion est invalide.');
}

export const connectorAttachmentChanged = () => new RequestError(409, 'connector_attachment_changed',
  'La liaison ou une de ses formes a changé. Vérifiez le diagramme avant de reprendre.');

export function connectorAttachmentShape(shape) {
  return Boolean(shape && connectorRootShape(shape) && !shape.locked && shape.opacity !== 0
    && shape.prototypeControl === undefined && shape.prototypeTargetId == null && shape.prototypeBranch == null);
}

export function connectorAttachmentEligible(connector, from, to) {
  return Boolean(connector?.type === 'connector' && connectorRootObject(connector) && !connector.locked && connector.opacity !== 0
    && !connector.cardDependency && (!connector.points || connector.points.length === 2 || connector.points.length === 4)
    && connectorAttachmentShape(from) && connectorAttachmentShape(to) && from.id !== to.id
    && connector.fromId === from.id && connector.toId === to.id);
}

export function connectorAttachmentAnchor(connector, from, to, destination) {
  return signature([pick(connector, [...shapeFields, 'fromId', 'toId', 'cardDependency', 'points', 'lineAnchors', 'lineRoute']),
    ...[from, to, destination].map(shape => pick(shape, shapeFields))]);
}

export function connectorAttachmentPatch(connector, from, to, destination, end) {
  const source = end === 'from' ? destination : from;
  const target = end === 'to' ? destination : to;
  const center = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });
  const anchor = end === 'from' ? 'fromId' : 'toId';
  const placement = connectorAttachmentBounds(center(source), center(target), Object.hasOwn(connector, 'points'));
  // Les points 3 et 4 portent les côtés d'attache : l'extrémité déplacée reprend un côté automatique, l'autre garde le sien.
  if (connector.points?.length === 4) placement.points.push(...connector.points.slice(2)
    .map((side, index) => index === (end === 'from' ? 0 : 1) ? { x: 0, y: 0 } : side));
  return {
    before: pick(connector, [anchor, ...placementFields]),
    after: { [anchor]: destination.id, ...placement },
  };
}
