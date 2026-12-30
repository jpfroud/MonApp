import { normalizeEditableLabelFormat, seesFormat } from './board-rich-text.mjs';
import { normalizeStickySketch } from './sticky-sketch.mjs';
import { originalStickyLook, seenStickyLook, stickyLook, stickyLookStyles } from './sticky-look.mjs';
import { atomicUpdateMessageLimit, identifier, invalid, operationInput, requireRecord, RequestError, signature } from './validation.mjs';

export const stickyClearBatchType = 'op-batch-sticky-clear';
export const stickyClearChanged = () => new RequestError(409, 'sticky_clear_changed',
  'La sélection a changé. Vérifiez le contenu des post-it avant de réessayer.');
export const stickyClearUnavailable = () => new RequestError(409, 'sticky_clear_unavailable',
  'Quittez l’atelier privé, les sous-groupes ou la présentation avant de vider les post-it.');

const empty = { text: '', tags: [], linkUrl: null };

/** Taille et style observés : les cinq styles, avec les deux dimensions ou aucune. */
function lookInput(look) {
  const { w, h } = requireRecord(look);
  const sized = Object.hasOwn(look, 'w') || Object.hasOwn(look, 'h');
  if (Object.keys(look).length !== stickyLookStyles.length + 2 * sized || !stickyLookStyles.every(field => Object.hasOwn(look, field))
    || sized && !(w > 0 && h > 0)) {
    throw invalid('Indiquez la taille et le style actuels de chaque post-it.');
  }
  return look;
}

function contentSide(input) {
  const { text, textFormat, stickySketch } = requireRecord(input);
  const label = operationInput({ id: 'texte', kind: 'update', objectId: 'texte', patch: { text }, expectedText: '' }).patch.text;
  const format = normalizeEditableLabelFormat(textFormat, label, { lists: true, links: true, highlights: true });
  let sketch = null;
  if (stickySketch !== null) {
    try { sketch = normalizeStickySketch(stickySketch); } catch (error) { throw invalid(error.spoken ?? error.message); }
  }
  if (Object.keys(input).length !== 3 || signature(format) !== signature(textFormat)) throw invalid('Indiquez le texte et le croquis de ce post-it.');
  return { text: label, textFormat: format, stickySketch: sketch };
}

/** Un post-it passe du texte au croquis, ou l’inverse : les deux contenus changent ensemble, et l’annulation échange les deux côtés. */
function contentSwapInput(input) {
  const { observedRevision, items } = input.stickyClear;
  if (items.length !== 1) throw invalid('Changez le contenu d’un seul post-it à la fois.');
  const { objectId, before: current, after: next } = requireRecord(items[0]);
  const { id, kind, patch, ...operation } = requireRecord(input.operations[0]);
  const [before, after] = [contentSide(current), contentSide(next)];
  if (Object.keys(items[0]).length !== 3 || Object.keys(operation).length !== 1 || kind !== 'update' || operation.objectId !== identifier(objectId)
    || signature(patch) !== signature({ text: after.text, stickySketch: after.stickySketch }) || signature(before) === signature(after)) {
    throw invalid('Indiquez l’ancien et le nouveau contenu de ce post-it.');
  }
  return { direction: 'swap', observedRevision, items: [{ objectId, before, after }],
    operations: [{ id: identifier(id), kind, objectId, patch: { text: after.text, stickySketch: after.stickySketch } }] };
}

/** Mise en forme du texte de chaque post-it après le lot. */
export function stickyClearFormats({ direction, items }) {
  return items.map(({ objectId, textFormat, after }) => ({ objectId, format: direction === 'clear' ? null : after ? after.textFormat : textFormat }));
}

export function stickyClearBatchInput(input, { allowEmpty = false, allowLook = true } = {}) {
  const { direction, observedRevision, items } = requireRecord(input.stickyClear);
  if (Object.keys(input).length !== 5 || Object.keys(input.stickyClear).length !== 3
    || ![...(allowLook ? ['swap'] : []), 'clear', 'restore'].includes(direction) || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || !Array.isArray(items) || items.length < 1 || items.length > 200
    || !Array.isArray(input.operations) || input.operations.length !== items.length) {
    throw invalid('Indiquez le contenu de 1 à 200 post-it et la révision du tableau.');
  }
  if (direction === 'swap') return contentSwapInput(input);
  const clear = direction === 'clear';
  const ids = new Set();
  const targets = new Set();
  // Restore repeats the original values and the client allocates new UUIDs for every ID.
  const restoreOperations = [];
  const operations = items.map((item, index) => {
    const { objectId, text, tags, linkUrl, textFormat } = requireRecord(item);
    const look = allowLook && Object.hasOwn(item, 'look') ? lookInput(item.look) : undefined;
    const operation = requireRecord(input.operations[index]);
    const { id, kind, patch } = operation;
    if (Object.keys(item).length !== (look ? 6 : 5) || Object.keys(operation).length !== 4
      || Object.keys(requireRecord(patch)).length !== 3 + (look ? Object.keys(look).length : 0) || kind !== 'update'
      || operation.objectId !== identifier(objectId) || targets.has(objectId) || ids.has(identifier(id))) {
      throw invalid('Visez une seule fois chaque post-it de la sélection.');
    }
    ids.add(id);
    targets.add(objectId);
    // Validate as a new value on a blank note. A legacy tag may be comparable but impossible to recreate.
    const chosen = look && Object.fromEntries(Object.entries(look).filter(([, value]) => value !== null));
    const original = { text, tags, linkUrl, ...chosen };
    const restored = operationInput({ id, kind, objectId, patch: original, expectedTags: [], expectedText: '' });
    const format = normalizeEditableLabelFormat(textFormat, text, { lists: true, links: true, highlights: true });
    // Le format, rond ou non, se vérifie sur l’objet lui-même : ici, l’une des deux tailles d’origine suffit.
    const looks = !look ? [undefined] : clear ? [originalStickyLook(look), originalStickyLook(look, 'ellipse')] : [look];
    const expected = clear ? empty : { text, tags, linkUrl };
    if (signature(restored.patch) !== signature(original) || signature(format) !== signature(textFormat)
      || patch.text !== expected.text || patch.linkUrl !== expected.linkUrl || !Array.isArray(patch.tags)
      || patch.tags.length !== expected.tags.length || patch.tags.some((tag, i) => tag !== expected.tags[i])
      || look && !looks.some(next => Object.entries(next).every(([field, value]) => patch[field] === value))) {
      throw invalid('Le contenu du lot doit pouvoir être rétabli à l’identique.');
    }
    restoreOperations.push({ id: id.padEnd(36, '0'), kind, objectId, patch: { text, tags, linkUrl, ...look } });
    return { id, kind, objectId, patch: look ? { ...patch } : expected };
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

export function checkStickyClearContent(object, currentFormat, item, clear, patch) {
  if (item.before) {
    const { textFormat, ...content } = item.before;
    if (signature({ text: object.text ?? '', stickySketch: object.stickySketch ?? null }) !== signature(content) || !seesFormat(currentFormat, textFormat)) {
      throw stickyClearChanged();
    }
    return { expectedText: object.text ?? null };
  }
  const expected = clear ? item : empty;
  if ((object.text ?? '') !== expected.text || (object.linkUrl ?? null) !== expected.linkUrl
    || signature(object.tags ?? []) !== signature(expected.tags)
    || !seesFormat(currentFormat, clear ? item.textFormat : null)) {
    throw stickyClearChanged();
  }
  if (item.look) {
    const original = originalStickyLook(item.look, object.shape);
    const [before, after] = clear ? [item.look, original] : [original, item.look];
    const sized = 'w' in after;
    if (signature(seenStickyLook(stickyLook(object, sized))) !== signature(seenStickyLook(before)) || signature(stickyLook(patch, sized)) !== signature(after)) throw stickyClearChanged();
  }
  return { expectedText: object.text ?? null, expectedTags: object.tags ?? [] };
}
