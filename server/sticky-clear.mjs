import { normalizeEditableLabelFormat } from './board-rich-text.mjs';
import { atomicUpdateMessageLimit, identifier, invalid, operationInput, requireRecord, RequestError, signature } from './validation.mjs';

export const stickyClearBatchType = 'op-batch-sticky-clear';
export const stickyClearChanged = () => new RequestError(409, 'sticky_clear_changed',
  'La sélection a changé. Vérifiez le contenu des post-it avant de réessayer.');
export const stickyClearUnavailable = () => new RequestError(409, 'sticky_clear_unavailable',
  'Quittez l’atelier privé, les sous-groupes ou la présentation avant de vider les post-it.');

const empty = { text: '', tags: [], linkUrl: null };

export function stickyClearBatchInput(input, { allowEmpty = false } = {}) {
  const { direction, observedRevision, items } = requireRecord(input.stickyClear);
  if (Object.keys(input).length !== 5 || Object.keys(input.stickyClear).length !== 3
    || !['clear', 'restore'].includes(direction) || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || !Array.isArray(items) || items.length < 1 || items.length > 200
    || !Array.isArray(input.operations) || input.operations.length !== items.length) {
    throw invalid('Indiquez le contenu de 1 à 200 post-it et la révision du tableau.');
  }
  const clear = direction === 'clear';
  const ids = new Set();
  const targets = new Set();
  // Restore repeats the original values and the client allocates new UUIDs for every ID.
  const restoreOperations = [];
  const operations = items.map((item, index) => {
    const { objectId, text, tags, linkUrl, textFormat } = requireRecord(item);
    const operation = requireRecord(input.operations[index]);
    const { id, kind, patch } = operation;
    if (Object.keys(item).length !== 5 || Object.keys(operation).length !== 4
      || Object.keys(requireRecord(patch)).length !== 3 || kind !== 'update'
      || operation.objectId !== identifier(objectId) || targets.has(objectId) || ids.has(identifier(id))) {
      throw invalid('Visez une seule fois chaque post-it de la sélection.');
    }
    ids.add(id);
    targets.add(objectId);
    // Validate as a new value on a blank note. A legacy tag may be comparable but impossible to recreate.
    const original = { text, tags, linkUrl };
    const restored = operationInput({ id, kind, objectId, patch: original, expectedTags: [], expectedText: '' });
    const format = normalizeEditableLabelFormat(textFormat, text, { lists: true, links: true });
    const expected = clear ? empty : original;
    if (signature(restored.patch) !== signature(original) || signature(format) !== signature(textFormat)
      || patch.text !== expected.text || patch.linkUrl !== expected.linkUrl || !Array.isArray(patch.tags)
      || patch.tags.length !== expected.tags.length || patch.tags.some((tag, i) => tag !== expected.tags[i])) {
      throw invalid('Le contenu du lot doit pouvoir être rétabli à l’identique.');
    }
    restoreOperations.push({ id: id.padEnd(36, '0'), kind, objectId, patch: original });
    return { id, kind, objectId, patch: expected };
  });
  if (!allowEmpty && !items.some(({ text, tags, linkUrl, textFormat }) => text || tags.length || linkUrl || textFormat)) {
    throw invalid('Les post-it sont déjà vides.');
  }
  const largest = { ...input, id: input.id.padEnd(36, '0'), operations: restoreOperations,
    stickyClear: { direction: 'restore', observedRevision: Number.MAX_SAFE_INTEGER, items } };
  if (Buffer.byteLength(JSON.stringify(largest)) > atomicUpdateMessageLimit) {
    throw invalid('Cette action groupée serait trop volumineuse à annuler.');
  }
  return { operations, direction, observedRevision, items };
}

export function checkStickyClearContent(object, currentFormat, item, clear) {
  const expected = clear ? item : empty;
  if ((object.text ?? '') !== expected.text || (object.linkUrl ?? null) !== expected.linkUrl
    || signature(object.tags ?? []) !== signature(expected.tags)
    || signature(currentFormat) !== signature(clear ? item.textFormat : null)) {
    throw stickyClearChanged();
  }
  return { expectedText: object.text ?? null, expectedTags: object.tags ?? [] };
}
