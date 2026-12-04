import { boardObjectInput, identifier, invalid, requireRecord } from './validation.mjs';

export const connectedShapeBatchType = 'op-batch-connected-shape';
const directions = new Map([
  ['right', [1, 0]], ['down', [0, 1]], ['left', [-1, 0]], ['up', [0, -1]],
]);
const spacing = 80;

export function isConnectedShapeSource(object) {
  return Boolean(object && (object.type === 'rect' || object.type === 'ellipse')
    && !Object.hasOwn(object, 'mindMapParentId') && !object.groupId && !object.frameParentId && !object.locked);
}

export function connectedShapeGuardInput(input) {
  const { sourceId, sourceRevision, direction } = requireRecord(input);
  if (!Number.isSafeInteger(sourceRevision) || sourceRevision < 0 || !directions.has(direction)) {
    throw invalid('Sélectionnez une forme et une direction de connexion valides.');
  }
  return { sourceId: identifier(sourceId), sourceRevision, direction };
}

export function connectedShapePair(source, direction, shapeId, connectorId) {
  const offset = directions.get(direction);
  if (!isConnectedShapeSource(source) || !offset) throw invalid('Cette forme ne peut pas être prolongée.');
  const [horizontal, vertical] = offset;
  const { w, h } = source;
  const dx = horizontal * (w + spacing);
  const dy = vertical * (h + spacing);
  const shape = boardObjectInput({
    id: shapeId, type: source.type, ...(source.shape && { shape: source.shape }),
    x: source.x + dx, y: source.y + dy, w, h, fill: '#f0eafa', stroke: '#7051a7',
  });
  return [shape, anchoredConnector(source, shape, connectorId)];
}

export function anchoredConnector(source, target, connectorId) {
  const start = { x: source.x + source.w / 2, y: source.y + source.h / 2 };
  const end = { x: target.x + target.w / 2, y: target.y + target.h / 2 };
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return boardObjectInput({
    id: connectorId, type: 'connector', fromId: source.id, toId: target.id, x, y,
    w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y),
    points: [{ x: start.x - x, y: start.y - y }, { x: end.x - x, y: end.y - y }],
    stroke: '#7051a7', lineAnchors: 'outline', lineEndArrow: 'arrow',
  });
}
