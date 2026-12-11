import { normalizeEditableLabelFormat } from './board-rich-text.mjs';
import { boardObjectInput, identifier, invalid, requireRecord } from './validation.mjs';

export function isConversionShapeType(type) {
  return type === 'rect' || type === 'ellipse';
}

export function isConvertibleBoardObject(object) {
  if (!object || object.groupId || object.frameParentId || object.locked || object.fromId || object.toId
    || object.prototypeTargetId || object.prototypeBranch || object.prototypeControl) return false;
  if (object.type === 'text' || object.type === 'sticky') return true;
  if (!isConversionShapeType(object.type) || object.rotation || object.rotationActive || Object.hasOwn(object, 'mindMapParentId')) return false;
  return object.shape == null || (object.type === 'ellipse' ? object.shape === 'ellipse'
    : object.shape === 'rectangle' || object.shape === 'rounded-rectangle');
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

export function objectConversionInput(value) {
  const { requestId, draftScope, observedRevision, currentObject, currentFormat, target, previousId } = requireRecord(value);
  if (Object.keys(value).length !== (previousId === undefined ? 6 : 7)
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0 || previousId === requestId) {
    throw invalid('La commande de conversion est invalide.');
  }
  const object = boardObjectInput(currentObject);
  const permitted = object.type === 'sticky' ? target === 'text' || (previousId !== undefined && isConversionShapeType(target))
    : target === 'sticky' && (object.type === 'text' || isConversionShapeType(object.type));
  if (!permitted) throw invalid('Ce changement de type est invalide.');
  const format = normalizeEditableLabelFormat(currentFormat, object.text ?? null, { lists: true, links: true });
  return { requestId: identifier(requestId), draftScope: identifier(draftScope), observedRevision, currentObject: object, currentFormat: format, target,
    ...(previousId !== undefined && { previousId: identifier(previousId) }) };
}
