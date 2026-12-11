import { identifier, invalid, requireRecord } from './validation.mjs';

export const stickyLockBatchLimit = 32;

export function stickyLockBatchInput(input) {
  const { requestId, draftScope, observedRevision, items } = requireRecord(input);
  if (Object.keys(input).length !== 4 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || !Array.isArray(items) || items.length < 2 || items.length > stickyLockBatchLimit) {
    throw invalid('La commande de verrouillage groupé est invalide.');
  }
  const targets = items.map(item => {
    const { objectId, locked, expectedLocked } = requireRecord(item);
    if (Object.keys(item).length !== 3 || typeof locked !== 'boolean' || typeof expectedLocked !== 'boolean') {
      throw invalid('L’état de verrouillage d’un post-it est invalide.');
    }
    return { objectId: identifier(objectId), locked, expectedLocked };
  });
  if (new Set(targets.map(({ objectId }) => objectId)).size !== targets.length
    || targets.every(({ locked, expectedLocked }) => locked === expectedLocked)) {
    throw invalid('Sélectionnez des post-it distincts dont au moins un doit changer.');
  }
  return { requestId: identifier(requestId), draftScope: identifier(draftScope), observedRevision, items: targets };
}
