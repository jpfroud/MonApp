import { boardRichTextFamilies, normalizeEditableLabelFormat } from './board-rich-text.mjs';
import { atomicLifecycleMessageLimit, coordinate, identifier, invalid, requireRecord, signature } from './validation.mjs';

export const mindMapRichFontBatchType = 'op-batch-mind-map-rich-font';
export const stickyRichFontBatchType = 'op-batch-sticky-rich-font';
export const objectRichFontBatchType = 'op-batch-object-rich-font';

// Whole-label family changes preserve all non-family markings, including list structure and links.
export function withMindMapFamily(text, format, family) {
  if (family !== null && !boardRichTextFamilies.includes(family)) throw invalid('La famille de caractères est inconnue.');
  const label = normalizeEditableLabelFormat(format, text, { lists: true, links: true, highlights: true })?.label;
  const { family: _family, ...defaults } = label?.defaults ?? {};
  if (family !== null) defaults.family = family;
  const runs = (label?.runs ?? []).map(({ family: _family, ...run }) => run)
    .filter(run => Object.keys(run).length > 2);
  const list = label?.list;
  if (!Object.keys(defaults).length && !runs.length && !list?.length) return null;
  return normalizeEditableLabelFormat({ version: 1, label: { basis: (text ?? '').replace(/\r\n?/gu, '\n'),
    ...(Object.keys(defaults).length && { defaults }), ...(runs.length && { runs }), ...(list?.length && { list }) } }, text, { lists: true, links: true, highlights: true });
}

/** Listes, liens et surlignages : ce qu’un style de texte entier ne touche jamais. */
function withoutMarks(text, format) {
  const label = normalizeEditableLabelFormat(format, text, { lists: true, links: true, highlights: true })?.label;
  const kept = [];
  for (const { start, end, link, highlight } of label?.runs ?? []) {
    if (link === undefined && highlight === undefined) continue;
    const last = kept.at(-1);
    if (last?.end === start && last.link === link && last.highlight === highlight) last.end = end;
    else kept.push({ start, end, link, highlight });
  }
  return { list: label?.list ?? [], kept };
}

export function mindMapRichFontInput(input) {
  return selectionRichFontInput(input, 'mindMapRichFont', 'mindMap');
}

export function stickyRichFontInput(input) {
  return selectionRichFontInput(input, 'stickyRichFont', 'sticky');
}

export function objectRichFontInput(input) {
  return selectionRichFontInput(input, 'objectRichFont', 'objects');
}

function selectionRichFontInput(input, field, target) {
  const nodes = target === 'mindMap', objects = target === 'objects';
  const guard = requireRecord(input[field]);
  const { observedRevision, items, marks } = guard;
  // `marks` : gras, italique, souligné, barré, couleur et police du texte entier, sur des textes, formes et post-it mêlés, ou un seul.
  const styled = objects && marks === true;
  if (Object.keys(input).length !== 5 || Object.keys(guard).length !== (styled ? 3 : 2)
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0 || !Array.isArray(items) || items.length < (styled ? 1 : 2) || items.length > 200
    || !Array.isArray(input.operations) || input.operations.length !== items.length) {
    throw invalid(objects ? 'Indiquez les formats de 2 à 200 textes ou formes et la révision du tableau.'
      : nodes ? 'Indiquez les formats de 2 à 200 nœuds et la révision du tableau.'
      : 'Indiquez les formats de 2 à 200 post-it et la révision du tableau.');
  }
  const ids = new Set(), targets = new Set();
  const keys = ['objectId', 'text', 'before', 'after', 'x', 'y', 'w', 'h', 'parentId', 'groupId',
    ...(nodes ? ['mindMapParentId'] : []), ...(objects ? ['labelType', 'shape', 'rotation', 'rotationActive'] : [])];
  const nullableId = value => value === null ? null : identifier(value);
  const operations = [];
  const normalized = items.map((item, index) => {
    const { objectId, text, before, after, x, y, w, h, parentId, mindMapParentId, groupId,
      labelType, shape, rotation, rotationActive } = requireRecord(item);
    const operation = requireRecord(input.operations[index]);
    const id = identifier(operation.id);
    if (Object.keys(item).length !== keys.length || keys.some(key => !Object.hasOwn(item, key))
      || (text !== null && (typeof text !== 'string' || text.length > 8192)) || Object.keys(operation).length !== 4
      || operation.kind !== 'update' || operation.objectId !== identifier(objectId) || targets.has(objectId) || ids.has(id)
      || Object.keys(requireRecord(operation.patch)).length) throw invalid('Visez une seule fois chaque objet, sans modifier son texte.');
    if (objects && (!(styled ? ['text', 'rect', 'ellipse', 'sticky'] : ['text', 'rect', 'ellipse']).includes(labelType) || rotationActive !== null && typeof rotationActive !== 'boolean')) {
      throw invalid('Visez un texte ou une forme simple avec sa géométrie observée.');
    }
    ids.add(id); targets.add(objectId);
    const expected = normalizeEditableLabelFormat(before, text, { lists: true, links: true, highlights: true });
    const next = normalizeEditableLabelFormat(after, text, { lists: true, links: true, highlights: true });
    if (signature(expected) !== signature(before) || signature(next) !== signature(after)
      || (styled ? signature(withoutMarks(text, expected)) !== signature(withoutMarks(text, next))
        : signature(withMindMapFamily(text, expected, null)) !== signature(withMindMapFamily(text, next, null)))) {
      throw invalid('Le changement de police doit conserver les autres marques, listes et liens.');
    }
    if (coordinate(w) <= 0 || coordinate(h) <= 0) throw invalid('La géométrie de la sélection doit être visible.');
    operations.push({ id, kind: 'update', objectId, patch: {} });
    return { objectId, text, before: expected, after: next, x: coordinate(x), y: coordinate(y), w, h,
      parentId: nullableId(parentId), ...(nodes && { mindMapParentId: nullableId(mindMapParentId) }), groupId: nullableId(groupId),
      ...(objects && { labelType, shape: nullableId(shape), rotation: rotation === null ? null : coordinate(rotation), rotationActive }) };
  });
  if (!normalized.some(item => signature(item.before) !== signature(item.after))) throw invalid('La police est déjà identique.');
  const maximum = { ...input, id: input.id.padEnd(36, '0'), operations: operations.map(op => ({ ...op, id: op.id.padEnd(36, '0') })),
    [field]: { observedRevision: Number.MAX_SAFE_INTEGER, items: normalized, ...(styled && { marks }) } };
  if (Buffer.byteLength(JSON.stringify(maximum)) > atomicLifecycleMessageLimit) throw invalid('Cette action groupée serait trop volumineuse à annuler.');
  return { operations, observedRevision, items: normalized, ...(styled && { marks: true }) };
}
