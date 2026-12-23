import { normalizeEditableLabelFormat } from './board-rich-text.mjs';
import { shownFigure } from './drawing-looks.mjs';
import { boardObjectInput, identifier, invalid, requireRecord } from './validation.mjs';

export function isConversionShapeType(type) {
  return type === 'rect' || type === 'ellipse';
}

export function isConvertibleBoardObject(object) {
  if (!object || object.groupId || object.locked || object.rotationActive || object.fromId || object.toId
    || object.prototypeTargetId || object.prototypeBranch || object.prototypeControl) return false;
  if (object.type === 'text' || object.type === 'sticky') return true;
  if (!isConversionShapeType(object.type) || object.rotation || object.rotationActive || Object.hasOwn(object, 'mindMapParentId')) return false;
  if (shownFigure(object)) return false;
  return object.shape == null || (object.type === 'ellipse' ? object.shape === 'ellipse'
    : object.shape === 'rectangle' || object.shape === 'rounded-rectangle');
}

export function isShapeConversionSource(object) {
  return isConvertibleBoardObject(object) && (object.type === 'text' || object.type === 'sticky')
    && !object.rotation && !object.rotationActive;
}

export function paragraphNoteStyle(object) {
  if (!object.color) return {};
  return { ...(object.textColor === undefined && { textColor: object.color }),
    ...(object.fill === undefined && { fill: '#fff1a5' }) };
}

export function noteParagraphStyle(object) {
  // A note's legacy color is its background, while a paragraph would interpret it as ink.
  return { ...(object.color !== undefined && { color: null }),
    ...(object.tags !== undefined && { tags: [] }) };
}

export function shapeNoteStyle(object) {
  return {
    ...(object.type === 'ellipse' && object.shape === undefined && { shape: 'ellipse' }),
    ...(object.textAlign === undefined && { textAlign: 'left' }),
    ...(object.color && object.stroke === undefined && { stroke: object.color }),
    ...(object.color && object.fill === undefined && { fill: '#fff1a5' }),
  };
}

export function shapeParagraphStyle(object) {
  // The legacy color describes a shape's outline. Preserve the label's own defaults on a bare paragraph.
  return {
    ...(object.color !== undefined && { color: null }),
    ...(object.fill !== undefined && { fill: null }),
    ...(object.stroke !== undefined && { stroke: null }),
    ...(object.strokeWidth !== undefined && { strokeWidth: null }),
    ...(object.shape !== undefined && { shape: null }), ...(object.figure !== undefined && { figure: null }),
    ...(object.textColor === undefined && { textColor: '#29263d' }),
    ...(object.fontSize === undefined && { fontSize: 17 }),
  };
}

export function formatAsShape(object, target) {
  const shape = target === 'ellipse' ? 'ellipse' : 'rectangle';
  if (object.type === 'text') {
    return { shape, ...(object.color !== undefined && { color: null }),
      ...(object.color && object.textColor === undefined && { textColor: object.color }) };
  }
  const width = object.strokeWidth ?? 1;
  return { shape, ...(object.fill === undefined && { fill: object.color ?? '#fff1a5' }),
    ...(object.color !== undefined && { color: null }),
    ...(object.stroke === undefined && { stroke: width > 1 ? '#534761' : '#25244614' }),
    ...(object.strokeWidth === undefined && { strokeWidth: width }),
    ...(object.textAlign === undefined && { textAlign: 'center' }),
    ...(object.tags !== undefined && { tags: [] }) };
}

/** Ce qu’un post-it accepte de perdre en changeant de type ; sans cette liste, la conversion est refusée comme avant. */
const noteReleases = ['tags', 'reactions'];

export function objectConversionInput(value) {
  const { requestId, draftScope, observedRevision, currentObject, currentFormat, target, previousId, releases } = requireRecord(value);
  if (Object.keys(value).length !== 6 + (previousId !== undefined) + (releases !== undefined)
    || releases !== undefined && (!Array.isArray(releases) || !releases.length || new Set(releases).size !== releases.length
      || !releases.every(release => noteReleases.includes(release)))
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0 || previousId === requestId) {
    throw invalid('La commande de conversion est invalide.');
  }
  const object = boardObjectInput(currentObject);
  const permitted = object.type === 'sticky' ? target === 'text' || isConversionShapeType(target)
    : object.type === 'text' ? target === 'sticky' || isConversionShapeType(target)
      : isConversionShapeType(object.type) && (target === 'sticky' || target === 'text');
  if (!permitted) throw invalid('Ce changement de type est invalide.');
  const format = normalizeEditableLabelFormat(currentFormat, object.text ?? null, { lists: true, links: true, highlights: true });
  return { requestId: identifier(requestId), draftScope: identifier(draftScope), observedRevision, currentObject: object, currentFormat: format, target,
    ...(previousId !== undefined && { previousId: identifier(previousId) }), ...(releases !== undefined && { releases }) };
}
