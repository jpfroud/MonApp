import { boardObjectInput, coordinate, identifier, invalid, operationInput, requireRecord } from './validation.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const createFields = ['id', 'type', 'x', 'y', 'w', 'h', 'text'];
const updateFields = ['id', 'kind', 'objectId', 'expectedCreatedRevision', 'expected', 'patch'];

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

export function visitorNoteOperation(input) {
  const operation = requireRecord(input);
  if ((operation.kind === 'undo' || operation.kind === 'redo') && exactFields(operation, ['id', 'kind', 'targetOperationId'])) {
    return { id: operationId(operation.id), kind: operation.kind, targetOperationId: operationId(operation.targetOperationId) };
  }
  if (operation.kind === 'create' && exactFields(operation, ['id', 'kind', 'object'])) {
    const object = requireRecord(operation.object);
    const hasColor = Object.hasOwn(object, 'color');
    if (object.type !== 'sticky' || !exactFields(object, hasColor ? [...createFields, 'color'] : createFields)) {
      throw invalid('Création de note invalide.');
    }
    const id = operationId(operation.id);
    const validated = boardObjectInput({ ...object, id: operationId(object.id), text: noteText(object.text) });
    const { id: objectId, type, x, y, w, h, text, color } = validated;
    return { id, kind: 'create', object: { id: objectId, type, x, y, w, h, text, ...(hasColor && { color }) } };
  }

  if (operation.kind !== 'update' || !exactFields(operation, updateFields)) throw invalid('Opération de note invalide.');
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
    return { id, kind: 'update', objectId, expectedCreatedRevision, expected: { text: validated.expectedText }, patch: { text: validated.patch.text } };
  }
  if (exactFields(expected, ['x', 'y']) && exactFields(patch, ['x', 'y'])) {
    return { id, kind: 'update', objectId, expectedCreatedRevision,
      expected: { x: coordinate(expected.x), y: coordinate(expected.y) }, patch: { x: coordinate(patch.x), y: coordinate(patch.y) } };
  }
  throw invalid('Indiquez le texte ou la position actuelle et la nouvelle valeur de la note.');
}
