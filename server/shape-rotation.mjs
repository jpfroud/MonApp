export function isLabelRotationType(type) {
  return type === 'sticky' || type === 'text';
}

export function isShapeRotationTarget(object) {
  const simple = object?.type === 'ellipse' ? object.shape === undefined || object.shape === 'ellipse'
    : object?.type === 'text' ? object.shape === undefined
      : (object?.type === 'rect' || object?.type === 'sticky') && (object.shape === undefined || object.shape === 'rectangle'
        || object.shape === 'rounded-rectangle' || object.type === 'sticky' && object.shape === 'ellipse');
  return Boolean(simple && object.w > 0 && object.h > 0 && object.groupId == null
    && object.prototypeTargetId == null && object.prototypeBranch == null && object.prototypeControl === undefined
    && !Object.hasOwn(object, 'mindMapParentId'));
}

/**
 * Deux façons d’écrire un angle. `rotationActive` : post-it, texte, rectangle ou ellipse seul, comme avant.
 * `turned` : tout le reste, groupes compris. Une version qui ne connaît pas `turned` montre l’objet droit et le laisse modifier.
 */
export function shapeRotationDegrees(object) {
  return (object.rotationActive === true || object.turned === true) && Number.isFinite(object.rotation) ? object.rotation : 0;
}

const turnedTypes = new Set(['rect', 'ellipse', 'sticky', 'text', 'image']);

/** Un trait et une liaison tournent par leurs points : ils n’ont pas d’angle. */
export function canHoldTurn(object) {
  return Boolean(object && turnedTypes.has(object.type) && object.w > 0 && object.h > 0
    && object.prototypeTargetId == null && object.prototypeBranch == null && object.prototypeControl === undefined
    && !Object.hasOwn(object, 'mindMapParentId'));
}

export function isValidTurn(object) {
  return canHoldTurn(object) && object.rotationActive !== true && Number.isFinite(object.rotation)
    && object.rotation !== 0 && Math.abs(object.rotation) <= 180;
}

export function rotateShapePoint(object, point, inverse = false) {
  const angle = shapeRotationDegrees(object);
  if (!angle) return point;
  const radians = (inverse ? -angle : angle) * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const cx = object.x + object.w / 2;
  const cy = object.y + object.h / 2;
  const dx = point.x - cx;
  const dy = point.y - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

export function clipboardSelectionCenter(objects) {
  const areas = objects.map(object => rotatedShapeBounds(object));
  const left = Math.min(...areas.map(({ x }) => x));
  const right = Math.max(...areas.map(({ x, w }) => x + w));
  const top = Math.min(...areas.map(({ y }) => y));
  const bottom = Math.max(...areas.map(({ y, h }) => y + h));
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
}

export function rotatedShapeBounds(object, box = object) {
  const angle = shapeRotationDegrees(object);
  if (!angle) return { x: box.x, y: box.y, w: box.w, h: box.h };
  const radians = angle * Math.PI / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const center = rotateShapePoint(object, { x: box.x + box.w / 2, y: box.y + box.h / 2 });
  // La silhouette compte, pas le type d’origine : une ellipse changée en rectangle a quatre coins.
  const ellipse = box === object && !object.figure && (object.shape === undefined ? object.type === 'ellipse' : object.shape === 'ellipse');
  const w = ellipse ? Math.hypot(box.w * cos, box.h * sin) : box.w * cos + box.h * sin;
  const h = ellipse ? Math.hypot(box.h * cos, box.w * sin) : box.h * cos + box.w * sin;
  return { x: center.x - w / 2, y: center.y - h / 2, w, h };
}

/** Position et taille de tout un contenu, formes tournées comprises. */
export function sceneBounds(objects) {
  const boxes = objects.map(object => rotatedShapeBounds(object));
  const x = Math.min(...boxes.map(box => box.x));
  const y = Math.min(...boxes.map(box => box.y));
  return { x, y, w: Math.max(...boxes.map(box => box.x + box.w)) - x, h: Math.max(...boxes.map(box => box.y + box.h)) - y };
}

const guardedFields = ['rotation', 'rotationActive', 'type', 'shape', 'frameParentId', 'groupId', 'mindMapParentId',
  'prototypeTargetId', 'prototypeBranch', 'prototypeControl'];

export const shapeRotationPermitRequired = 'board_shape_rotation_permit_required';

// Earlier servers understand the raw angle but cannot compare the adopted representation.
export const shapeRotationSchema = `
  CREATE TRIGGER IF NOT EXISTS board_shape_rotation_require_permit
  BEFORE UPDATE OF payload ON board_objects
  WHEN OLD.deleted = 0 AND NEW.deleted = 0 AND json_extract(OLD.payload, '$.rotationActive') = 1
    AND (${guardedFields.map(field => `json_extract(NEW.payload, '$.${field}') IS NOT json_extract(OLD.payload, '$.${field}')`).join(' OR ')})
    AND NOT EXISTS (SELECT 1 FROM board_rich_text_permits p WHERE p.board_id = OLD.board_id AND p.object_id = OLD.id)
  BEGIN
    SELECT RAISE(ABORT, '${shapeRotationPermitRequired}');
  END;
`;
