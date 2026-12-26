import { boardObjectInput, coordinate, identifier, invalid, requireRecord } from './validation.mjs';

export const connectedShapeBatchType = 'op-batch-connected-shape';
const directions = new Map([
  ['right', [1, 0]], ['down', [0, 1]], ['left', [-1, 0]], ['up', [0, -1]],
]);
const spacing = 80;
const maximumCoordinate = 100_000_000;
const maximumDimension = 1_000_000;

function isAvailableSource(object) {
  return !Object.hasOwn(object, 'mindMapParentId') && !object.groupId && !object.locked;
}

export function isConnectedShapeSource(object) {
  return Boolean(object && (object.type === 'rect' || object.type === 'ellipse') && isAvailableSource(object));
}

export function isConnectorDropSource(object) {
  return Boolean(object && (object.type === 'sticky' ? isAvailableSource(object) : isConnectedShapeSource(object))
    && !object.prototypeControl && object.opacity !== 0 && object.w > 0 && object.h > 0);
}

const ink = '#33404b';
const shapeStyle = { stroke: ink, fill: '#ffffff', strokeWidth: 2, textAlign: 'center' };
const drawnDefaults = new Map([
  ['sticky', { type: 'sticky', w: 160, h: 160, color: '#fff1a5' }],
  ['rect', { type: 'rect', shape: 'rectangle', w: 184, h: 104, ...shapeStyle }],
  ['ellipse', { type: 'ellipse', shape: 'ellipse', w: 128, h: 128, ...shapeStyle }],
]);
const sideNormals = new Map([['n', [0, -1]], ['e', [1, 0]], ['s', [0, 1]], ['w', [-1, 0]]]);
const lineRoutes = new Set(['straight', 'elbow', 'curve']);
const lineEnds = new Set(['none', 'arrow']);
// Paire attendue par les versions qui ne transmettent pas le trait dessiné.
const dropDefaults = new Map([
  ['sticky', { type: 'sticky', w: 188, h: 160, color: '#fff1a5' }],
  ['rect', { type: 'rect', shape: 'rectangle', w: 180, h: 106, stroke: '#7051a7', fill: '#f0eafa' }],
  ['ellipse', { type: 'ellipse', shape: 'ellipse', w: 155, h: 108, stroke: '#7051a7', fill: '#f0eafa' }],
]);
const appearance = ['type', 'shape', 'figure', 'w', 'h', 'color', 'fill', 'stroke', 'strokeWidth', 'opacity',
  'fontSize', 'textColor', 'fontWeight', 'fontStyle', 'textAlign'];

function lineInput(value) {
  const { route, endArrow, side } = requireRecord(value);
  if (Object.keys(value).length !== (side === undefined ? 2 : 3) || !lineRoutes.has(route) || !lineEnds.has(endArrow)
    || side !== undefined && !sideNormals.has(side)) throw invalid('Le tracé de la liaison est invalide.');
  return { route, endArrow, ...(side !== undefined && { side }) };
}

function dropInput(value) {
  const { x, y, target, line } = requireRecord(value);
  if (Object.keys(value).length !== (line === undefined ? 3 : 4) || (target !== 'same' && !dropDefaults.has(target))) {
    throw invalid('Choisissez une forme ou un post-it à relier.');
  }
  return { x: coordinate(x), y: coordinate(y), target, ...(line !== undefined && { line: lineInput(line) }) };
}

export function connectedShapeGuardInput(input) {
  const { sourceId, sourceRevision, direction, drop } = requireRecord(input);
  if (Object.keys(input).length !== 3 || !Number.isSafeInteger(sourceRevision) || sourceRevision < 0
    || (drop === undefined && !directions.has(direction))) {
    throw invalid('Sélectionnez une forme et une direction de connexion valides.');
  }
  return { sourceId: identifier(sourceId), sourceRevision, ...(drop === undefined ? { direction } : { drop: dropInput(drop) }) };
}

export function connectedShapePair(source, placement, shapeId, connectorId) {
  if (typeof placement === 'object') {
    if (!isConnectorDropSource(source)) throw invalid('Cet objet ne peut pas être prolongé.');
    const { x, y, target, line } = dropInput(placement);
    const style = target === 'same'
      ? Object.fromEntries(appearance.filter(key => Object.hasOwn(source, key)).map(key => [key, source[key]]))
      : (line ? drawnDefaults : dropDefaults).get(target);
    const [left, top] = line ? entryOffset(source, line.side, { x, y }, style) : [style.w / 2, style.h / 2];
    const object = boardObjectInput({ ...style, id: shapeId, text: '', x: x - left, y: y - top });
    return [object, buildConnector(source, object, connectorId, true, line)];
  }
  const offset = directions.get(placement);
  if (!isConnectedShapeSource(source) || !offset) throw invalid('Cette forme ne peut pas être prolongée.');
  const [horizontal, vertical] = offset;
  const { w, h } = source;
  const dx = horizontal * (w + spacing);
  const dy = vertical * (h + spacing);
  const shape = boardObjectInput({
    id: shapeId, type: source.type, ...(source.shape && { shape: source.shape }), ...(source.figure && { figure: source.figure }),
    x: source.x + dx, y: source.y + dy, w, h, fill: '#f0eafa', stroke: '#7051a7',
  });
  return [shape, buildConnector(source, shape, connectorId, false)];
}

// Le bord qui fait face au départ du lien se pose à l'endroit où le lien a été lâché.
function entryOffset(source, side, point, { w, h }) {
  const [horizontal, vertical] = sideNormals.get(side) ?? [0, 0];
  const dx = point.x - (source.x + source.w * (1 + horizontal) / 2);
  const dy = point.y - (source.y + source.h * (1 + vertical) / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return [dx < 0 ? w : 0, h / 2];
  return [w / 2, dy < 0 ? h : 0];
}

export function anchoredConnector(source, target, connectorId) {
  return buildConnector(source, target, connectorId, true, { route: 'straight', endArrow: 'arrow' });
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

function buildConnector(source, target, connectorId, fitFallback, line) {
  const horizontal = connectorAxis(source.x + source.w / 2, target.x + target.w / 2, fitFallback);
  const vertical = connectorAxis(source.y + source.h / 2, target.y + target.h / 2, fitFallback);
  return boardObjectInput({
    id: connectorId, type: 'connector', fromId: source.id, toId: target.id, x: horizontal.origin, y: vertical.origin,
    w: horizontal.size, h: vertical.size,
    points: [{ x: horizontal.start, y: vertical.start }, { x: horizontal.end, y: vertical.end },
      ...(line?.side ? [sideNormals.get(line.side), [0, 0]].map(([x, y]) => ({ x, y })) : [])],
    stroke: line ? ink : '#7051a7', lineAnchors: 'outline', lineEndArrow: line?.endArrow ?? 'arrow',
    ...(line && line.route !== 'straight' && { lineRoute: line.route }),
  });
}
