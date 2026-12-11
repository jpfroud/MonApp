import { normalizeEditableLabelFormat } from './board-rich-text.mjs';
import { boardObjectInput, identifier, invalid, requireRecord } from './validation.mjs';

export function isConvertibleTextObject(object) {
  return Boolean(object && (object.type === 'text' || object.type === 'sticky') && !object.groupId && !object.frameParentId
    && !object.locked && !object.fromId && !object.toId && !object.prototypeTargetId && !object.prototypeBranch
    && !object.prototypeControl);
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

export function objectConversionInput(value) {
  const { requestId, draftScope, observedRevision, currentObject, currentFormat, target, previousId } = requireRecord(value);
  if (Object.keys(value).length !== (previousId === undefined ? 6 : 7)
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || (target !== 'text' && target !== 'sticky') || previousId === requestId) throw invalid('La commande de conversion est invalide.');
  const object = boardObjectInput(currentObject);
  if ((object.type !== 'sticky' && object.type !== 'text') || target === object.type) throw invalid('Ce changement de type est invalide.');
  const format = normalizeEditableLabelFormat(currentFormat, object.text ?? null, { lists: true, links: true });
  return { requestId: identifier(requestId), draftScope: identifier(draftScope), observedRevision, currentObject: object, currentFormat: format, target,
    ...(previousId !== undefined && { previousId: identifier(previousId) }) };
}
