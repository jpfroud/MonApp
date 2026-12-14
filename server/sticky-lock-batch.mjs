import { identifier, invalid, requireRecord } from './validation.mjs';

export const stickyLockBatchLimit = 32;

export function isSelectionLockTarget(object, bounds) {
  return ['sticky', 'text', 'rect', 'ellipse'].includes(object.type)
    && object.groupId == null && object.frameParentId == null && !Object.hasOwn(object, 'mindMapParentId')
    && object.prototypeTargetId == null && object.prototypeBranch == null && object.prototypeControl == null
    && object.opacity !== 0 && object.w > 0 && object.h > 0
    && (!bounds || Math.abs(object.x + object.w / 2) <= bounds.width / 2 && Math.abs(object.y + object.h / 2) <= bounds.height / 2);
}

export function stickyLockBatchInput(input) {
  const { requestId, draftScope, observedRevision, items, selection } = requireRecord(input);
  if (Object.keys(input).length !== (selection === true ? 5 : 4) || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || !Array.isArray(items) || items.length < 2 || items.length > stickyLockBatchLimit) {
    throw invalid('La commande de verrouillage groupé est invalide.');
  }
  const targets = items.map(item => {
    const { objectId, locked, expectedLocked } = requireRecord(item);
    if (Object.keys(item).length !== 3 || typeof locked !== 'boolean' || typeof expectedLocked !== 'boolean') {
      throw invalid('L’état de verrouillage d’un objet est invalide.');
    }
    return { objectId: identifier(objectId), locked, expectedLocked };
  });
  if (new Set(targets.map(({ objectId }) => objectId)).size !== targets.length
    || targets.every(({ locked, expectedLocked }) => locked === expectedLocked)) {
    throw invalid('Sélectionnez des objets distincts dont au moins un doit changer.');
  }
  return { requestId: identifier(requestId), draftScope: identifier(draftScope), observedRevision, items: targets, ...(selection && { selection }) };
}
