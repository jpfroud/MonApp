import { boardObjectInput, identifier, invalid, requireRecord } from './validation.mjs';

export const connectedShapeBatchType = 'op-batch-connected-shape';
const directions = new Map([
  ['right', [1, 0]], ['down', [0, 1]], ['left', [-1, 0]], ['up', [0, -1]],
]);
const spacing = 80;
const maximumCoordinate = 100_000_000;
const maximumDimension = 1_000_000;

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
  return [shape, buildConnector(source, shape, connectorId, false)];
}

export function anchoredConnector(source, target, connectorId) {
  return buildConnector(source, target, connectorId, true);
}

function connectorAxis(source, target, fitFallback) {
  const clamp = position => Math.max(-maximumCoordinate, Math.min(maximumCoordinate, position));
  const start = fitFallback ? clamp(source) : source;
  const end = fitFallback ? clamp(target) : target;
  const dimension = Math.abs(start - end);
  // For distant anchors the live endpoints are resolved by ID. Center the fallback to bound each offset.
  const centered = fitFallback && dimension > maximumDimension;
  const origin = centered ? (start + end) / 2 : Math.min(start, end);
  return { origin, size: centered ? maximumDimension : dimension, start: start - origin, end: end - origin };
}

function buildConnector(source, target, connectorId, fitFallback) {
  const horizontal = connectorAxis(source.x + source.w / 2, target.x + target.w / 2, fitFallback);
  const vertical = connectorAxis(source.y + source.h / 2, target.y + target.h / 2, fitFallback);
  return boardObjectInput({
    id: connectorId, type: 'connector', fromId: source.id, toId: target.id, x: horizontal.origin, y: vertical.origin,
    w: horizontal.size, h: vertical.size,
    points: [{ x: horizontal.start, y: vertical.start }, { x: horizontal.end, y: vertical.end }],
    stroke: '#7051a7', lineAnchors: 'outline', lineEndArrow: 'arrow',
  });
}
