import { boardObjectInput, coordinate, identifier, invalid, operationInput, requireRecord } from './validation.mjs';
import { boardRichTextLimits, normalizeEditableLabelFormat } from './board-rich-text.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const noteColorHex = /^#[0-9a-f]{6}$/iu;
const noteResizeFields = ['x', 'y', 'w', 'h'];
const minimumResizedNoteDimension = 16;
const noteTextStyleFields = new Set(['fontSize', 'textAlign', 'fontWeight', 'fontStyle', 'textColor']);
const createFields = ['id', 'type', 'x', 'y', 'w', 'h', 'text'];
const updateFields = ['id', 'kind', 'objectId', 'expectedCreatedRevision', 'expected', 'patch'];
const richFields = ['id', 'kind', 'objectId', 'expectedCreatedRevision', 'observedRevision', 'expectedText', 'text', 'textFormat'];

function exactFields(value, fields) {
  return Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

function operationId(value) {
  if (typeof value !== 'string' || !uuid.test(value)) throw invalid('Identifiant de contribution invalide.');
  return value.toLowerCase();
}

function noteText(value) {
  if (typeof value !== 'string' || !value.isWellFormed()) throw invalid('Texte de note invalide.');
  return value;
}

function richTextValue(value) {
  if (value === null) return null;
  const text = noteText(value);
  if (text.length > boardRichTextLimits.text) throw invalid('Le texte de la note dépasse la taille autorisée.');
  return text;
}

export function visitorNoteColors(object) {
  return { color: object.color ?? null, fill: object.fill ?? null };
}

export function visitorNoteBounds({ x, y, w, h }) {
  return { x, y, w, h };
}

export function isVisitorNoteTextStyleField(field) {
  return noteTextStyleFields.has(field);
}

export function visitorNoteTextStyleField(patch) {
  const keys = Object.keys(patch);
  return keys.length === 1 && isVisitorNoteTextStyleField(keys[0]) ? keys[0] : null;
}

export function visitorNoteOperation(input, supportsFreeText = false) {
  const operation = requireRecord(input);
  const isText = Object.hasOwn(operation, 'objectType');
  if (isText && (!supportsFreeText || operation.objectType !== 'text')) throw invalid('Type de contribution invalide.');
  const type = isText ? { objectType: 'text' } : {};
  const matches = fields => exactFields(operation, isText ? [...fields, 'objectType'] : fields);
  if ((operation.kind === 'undo' || operation.kind === 'redo') && matches(['id', 'kind', 'targetOperationId'])) {
    return { id: operationId(operation.id), kind: operation.kind, targetOperationId: operationId(operation.targetOperationId), ...type };
  }
  if (operation.kind === 'rich-text' && matches(richFields)) {
    const { expectedCreatedRevision, observedRevision } = operation;
    if (!Number.isSafeInteger(expectedCreatedRevision) || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
      throw invalid('La révision observée de la note est invalide.');
    }
    const expectedText = richTextValue(operation.expectedText);
    const text = richTextValue(operation.text);
    const textFormat = normalizeEditableLabelFormat(operation.textFormat, text, { lists: true, links: false });
    return { id: operationId(operation.id), kind: 'rich-text', objectId: identifier(operation.objectId),
      expectedCreatedRevision, observedRevision, expectedText, text, textFormat, ...type };
  }
  if (operation.kind === 'create' && exactFields(operation, ['id', 'kind', 'object'])) {
    const object = requireRecord(operation.object);
    const hasColor = Object.hasOwn(object, 'color');
    const allowed = object.type === 'sticky' || (object.type === 'text' && supportsFreeText && !hasColor);
    if (!allowed || !exactFields(object, hasColor ? [...createFields, 'color'] : createFields)) {
      throw invalid('Création de note invalide.');
    }
    const id = operationId(operation.id);
    const validated = boardObjectInput({ ...object, id: operationId(object.id), text: noteText(object.text) });
    const { id: objectId, type, x, y, w, h, text, color } = validated;
    return { id, kind: 'create', object: { id: objectId, type, x, y, w, h, text, ...(hasColor && { color }) } };
  }

  if (operation.kind !== 'update' || !matches(updateFields)) throw invalid('Opération de note invalide.');
  const { expectedCreatedRevision } = operation;
  if (!Number.isSafeInteger(expectedCreatedRevision)) {
    throw invalid('La révision de création de la note est invalide.');
  }
  const id = operationId(operation.id);
  const objectId = identifier(operation.objectId);
  const expected = requireRecord(operation.expected);
  const patch = requireRecord(operation.patch);
  if (exactFields(expected, ['text']) && exactFields(patch, ['text'])) {
    const validated = operationInput({ id, kind: 'update', objectId, expectedText: noteText(expected.text), patch: { text: noteText(patch.text) } });
    return { id, kind: 'update', objectId, expectedCreatedRevision, expected: { text: validated.expectedText }, patch: { text: validated.patch.text }, ...type };
  }
  if (exactFields(expected, ['x', 'y']) && exactFields(patch, ['x', 'y'])) {
    return { id, kind: 'update', objectId, expectedCreatedRevision,
      expected: { x: coordinate(expected.x), y: coordinate(expected.y) }, patch: { x: coordinate(patch.x), y: coordinate(patch.y) }, ...type };
  }
  if (isText) throw invalid('Seuls le texte ou la position de cette zone peuvent être modifiés.');
  if (exactFields(expected, noteResizeFields) && exactFields(patch, noteResizeFields)) {
    const normalize = value => operationInput({ id, kind: 'update', objectId, patch: visitorNoteBounds(value) }).patch;
    const previous = normalize(expected);
    const next = normalize(patch);
    if (['w', 'h'].some(key => next[key] !== previous[key] && next[key] < minimumResizedNoteDimension)) {
      throw invalid('Une dimension redimensionnée doit mesurer au moins 16 unités.');
    }
    return { id, kind: 'update', objectId, expectedCreatedRevision, expected: previous, patch: next };
  }
  if (exactFields(expected, ['color', 'fill'])) {
    const field = expected.fill === null ? 'color' : 'fill';
    const next = patch[field];
    if (!exactFields(patch, [field]) || typeof next !== 'string' || !noteColorHex.test(next)) {
      throw invalid('Indiquez une couleur hexadécimale pour le champ de couleur actif de la note.');
    }
    const entries = Object.entries(expected).filter(([, value]) => value !== null);
    const validated = entries.length ? operationInput({ id, kind: 'update', objectId, patch: Object.fromEntries(entries) }).patch : {};
    return { id, kind: 'update', objectId, expectedCreatedRevision, expected: visitorNoteColors(validated), patch: { [field]: next } };
  }
  const style = visitorNoteTextStyleField(patch);
  if (style && exactFields(expected, [style])) {
    const normalize = value => operationInput({ id, kind: 'update', objectId, patch: { [style]: value } }).patch[style];
    const previous = expected[style] === null ? null : normalize(expected[style]);
    const next = normalize(patch[style]);
    if (style === 'fontSize' && next !== null && (next < 8 || next > 128)) {
      throw invalid('La taille du texte doit être comprise entre 8 et 128 unités.');
    }
    if (style === 'textColor' && !noteColorHex.test(next)) throw invalid('Indiquez une couleur de texte hexadécimale.');
    return { id, kind: 'update', objectId, expectedCreatedRevision, expected: { [style]: previous }, patch: { [style]: next } };
  }
  throw invalid('Indiquez les valeurs actuelles et les nouvelles valeurs du post-it.');
}
