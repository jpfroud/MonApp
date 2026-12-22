import { boardObjectInput, coordinate, identifier, invalid, operationInput, requireRecord } from './validation.mjs';
import { boardRichTextLimits, normalizeEditableLabelFormat } from './board-rich-text.mjs';
import { stickyTagKey, stickyTagLabel, stickyTagLimit } from './sticky-tags.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const noteColorHex = /^#[0-9a-f]{6}$/iu;
const shapeFillHex = /^#[0-9a-f]{8}$/iu;
const rectangularShapes = new Set(['rectangle', 'rounded-rectangle']);
const basicShapes = new Set([...rectangularShapes, 'ellipse']);
const shapeCreateFields = ['id', 'type', 'x', 'y', 'w', 'h', 'stroke', 'fill'];
const minimumCreatedShapeDimension = 8;
const noteResizeFields = ['x', 'y', 'w', 'h'];
const minimumResizedNoteDimension = 16;
const noteTextStyleFields = new Set(['fontSize', 'textAlign', 'fontWeight', 'fontStyle', 'textColor']);
const connectorStyleFields = new Set(['text', 'lineRoute', 'linePattern', 'lineStartArrow', 'lineEndArrow', 'stroke', 'strokeWidth']);
const createFields = ['id', 'type', 'x', 'y', 'w', 'h', 'text'];
const penFields = ['id', 'type', 'x', 'y', 'w', 'h', 'points', 'color', 'strokeWidth'];
const visitorPenPointLimit = 1_800;
const updateFields = ['id', 'kind', 'objectId', 'expectedCreatedRevision', 'expected', 'patch'];
const richFields = ['id', 'kind', 'objectId', 'expectedCreatedRevision', 'observedRevision', 'expectedText', 'text', 'textFormat'];

// The private history family is distinct from the actual scene object type.
export const visitorFreeTextStyleHistoryType = 'text-style';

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

function visitorTextStyleValues(id, objectId, expected, patch) {
  const style = visitorNoteTextStyleField(patch);
  if (!style || !exactFields(expected, [style])) throw invalid('Indiquez le style actuel et la nouvelle valeur du texte.');
  const normalize = value => operationInput({ id, kind: 'update', objectId, patch: { [style]: value } }).patch[style];
  const previous = expected[style] === null ? null : normalize(expected[style]);
  const next = normalize(patch[style]);
  if (style === 'fontSize' && next !== null && (next < 8 || next > 128)) {
    throw invalid('La taille du texte doit être comprise entre 8 et 128 unités.');
  }
  if (style === 'textColor' && !noteColorHex.test(next)) throw invalid('Indiquez une couleur de texte hexadécimale.');
  return { expected: { [style]: previous }, patch: { [style]: next } };
}

export function isVisitorShapeColorField(field) {
  return field === 'fill' || field === 'stroke';
}

export function isVisitorBasicShapeType(type) {
  return type === 'rect' || type === 'ellipse';
}

export function isVisitorBasicShape(object) {
  return Boolean(object && isVisitorBasicShapeType(object.type) && (object.shape == null || basicShapes.has(object.shape))
    && object.rotationActive !== true
    && !Object.hasOwn(object, 'mindMapParentId') && !object.groupId && !object.frameParentId && !object.locked
    && !object.prototypeTargetId && !object.prototypeBranch && !object.prototypeControl && !object.linkUrl);
}

export function isVisitorConnectorAnchor(object) {
  return Boolean(object && (object.type === 'sticky' || isVisitorBasicShape(object))
    && !object.groupId && !object.frameParentId && !object.locked && !Object.hasOwn(object, 'mindMapParentId')
    && !object.prototypeTargetId && !object.prototypeBranch && !object.prototypeControl && !object.linkUrl
    && !object.url && !object.attachmentId);
}

export function isVisitorRemovableNote(object) {
  return object?.type === 'sticky' && isVisitorConnectorAnchor(object);
}

export function isVisitorStickyTagTarget(object) {
  return isVisitorRemovableNote(object) && object.opacity !== 0 && object.rotationActive !== true;
}

export function isVisitorStickyTagsValue(value) {
  if (value === null) return true;
  if (!Array.isArray(value) || value.length > stickyTagLimit) return false;
  const keys = new Set();
  for (const label of value) {
    if (typeof label !== 'string' || stickyTagLabel(label, true) !== label) return false;
    const key = stickyTagKey(label);
    if (keys.has(key)) return false;
    keys.add(key);
  }
  return true;
}

export function visitorStickyTags(object) {
  return Object.hasOwn(object, 'tags') ? object.tags : null;
}

export function visitorStickyTagsValues(expected, patch) {
  if (!exactFields(requireRecord(expected), ['tags']) || !exactFields(requireRecord(patch), ['tags'])
    || !isVisitorStickyTagsValue(expected.tags) || !Array.isArray(patch.tags) || !isVisitorStickyTagsValue(patch.tags)
    || patch.tags.some(label => stickyTagLabel(label, (expected.tags ?? []).includes(label)) !== label)) {
    throw invalid('Indiquez les étiquettes actuelles et les nouvelles étiquettes du post-it.');
  }
  return { expected: { tags: expected.tags }, patch: { tags: patch.tags } };
}

export function isVisitorStickyStrokeValue(value) {
  return value === null || (typeof value === 'string' && value.length <= 64 && /^[\w#(),.%+\s/-]+$/u.test(value));
}

export function visitorStickyStrokeValues(expected, patch) {
  if (!exactFields(requireRecord(expected), ['stroke']) || !exactFields(requireRecord(patch), ['stroke'])
    || !isVisitorStickyStrokeValue(expected.stroke) || typeof patch.stroke !== 'string' || !noteColorHex.test(patch.stroke)) {
    throw invalid('Indiquez le contour actuel et une nouvelle couleur hexadécimale.');
  }
  return { expected: { stroke: expected.stroke }, patch: { stroke: patch.stroke } };
}

export function isVisitorStickyStrokeWidthValue(value) {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 32);
}

export function visitorStickyStrokeWidthValues(expected, patch) {
  if (!exactFields(requireRecord(expected), ['strokeWidth']) || !exactFields(requireRecord(patch), ['strokeWidth'])
    || !isVisitorStickyStrokeWidthValue(expected.strokeWidth) || patch.strokeWidth === null || !isVisitorStickyStrokeWidthValue(patch.strokeWidth)) {
    throw invalid('Indiquez l’épaisseur actuelle et une nouvelle épaisseur entre 0 et 32.');
  }
  return { expected: { strokeWidth: expected.strokeWidth }, patch: { strokeWidth: patch.strokeWidth } };
}

export function isVisitorStickyShapeValue(value) {
  return Boolean(value && exactFields(value, ['shape', 'w', 'h'])
    && [null, 'rectangle', 'rounded-rectangle', 'ellipse'].includes(value.shape)
    && [value.w, value.h].every(dimension => typeof dimension === 'number' && Number.isFinite(dimension) && dimension >= 0 && dimension <= 1e6));
}

export function visitorStickyShape(object) {
  return { shape: object.shape ?? null, w: object.w, h: object.h };
}

export function visitorStickyShapeValues(expected, patch) {
  if (!isVisitorStickyShapeValue(requireRecord(expected)) || !isVisitorStickyShapeValue(requireRecord(patch))
    || !['rounded-rectangle', 'ellipse'].includes(patch.shape)) throw invalid('Indiquez le format et les dimensions actuelles et souhaitées du post-it.');
  const side = Math.max(16, Math.min(expected.w, expected.h));
  // Un navigateur ouvert avant la mise à jour propose encore l’ancien rectangle.
  const widths = patch.shape === 'ellipse' || patch.w === patch.h ? [side] : [side * 5 / 3, side * 188 / 160];
  if (!widths.includes(patch.w) || patch.h !== side) throw invalid('Les dimensions doivent correspondre au nouveau format du post-it.');
  return { expected: visitorStickyShape(expected), patch: visitorStickyShape(patch) };
}

export function isVisitorStyledConnector(object) {
  return Boolean(object?.type === 'connector' && object.fromId && object.toId && object.fromId !== object.toId
    && !object.groupId && !object.frameParentId && !object.locked && !object.cardDependency
    && !object.prototypeTargetId && !object.prototypeBranch && !object.prototypeControl
    && !object.linkUrl && !object.url && !object.attachmentId);
}

export function isVisitorConnectorStyleField(field) {
  return connectorStyleFields.has(field);
}

function connectorAnchor(value) {
  const anchor = requireRecord(value);
  if (!exactFields(anchor, ['objectId', 'createdRevision']) || !Number.isSafeInteger(anchor.createdRevision)) {
    throw invalid('L’extrémité du connecteur est invalide.');
  }
  return { objectId: identifier(anchor.objectId), createdRevision: anchor.createdRevision };
}

function basicShape(input) {
  const hasShape = Object.hasOwn(input, 'shape');
  const matchesType = input.type === 'rect' ? rectangularShapes.has(input.shape) : input.shape === 'ellipse';
  if (!exactFields(input, hasShape ? [...shapeCreateFields, 'shape'] : shapeCreateFields) || (hasShape && !matchesType)
    || typeof input.stroke !== 'string' || !noteColorHex.test(input.stroke)
    || typeof input.fill !== 'string' || !shapeFillHex.test(input.fill)) {
    throw invalid('Création de forme invalide.');
  }
  const { id, type, x, y, w, h, fill, stroke, shape } = boardObjectInput({ ...input, id: operationId(input.id) });
  if (w < minimumCreatedShapeDimension || h < minimumCreatedShapeDimension) {
    throw invalid('Une nouvelle forme doit mesurer au moins huit unités sur chaque axe.');
  }
  return { id, type, x, y, w, h, stroke, fill, ...(hasShape && { shape }) };
}

function connectorStyleValue(id, objectId, field, input, patch) {
  if (input === null) return null;
  if (field === 'text') noteText(input);
  if (patch && field === 'stroke' && (typeof input !== 'string' || !noteColorHex.test(input))) {
    throw invalid('Indiquez une couleur hexadécimale sur six chiffres.');
  }
  return operationInput({ id, kind: 'update', objectId, patch: { [field]: input } }).patch[field];
}

function connectorStyleOperation(operation, supported) {
  const { connectorField: field, kind, objectType } = operation;
  if (!supported || objectType !== 'connector' || !isVisitorConnectorStyleField(field)) {
    throw invalid('Propriété de connecteur invalide.');
  }
  const id = operationId(operation.id);
  if ((kind === 'undo' || kind === 'redo') && exactFields(operation, ['id', 'kind', 'objectType', 'connectorField', 'targetOperationId'])) {
    return { id, kind, objectType, connectorField: field, targetOperationId: operationId(operation.targetOperationId) };
  }
  if (kind !== 'update' || !exactFields(operation, [...updateFields, 'objectType', 'connectorField', 'from', 'to'])
    || !Number.isSafeInteger(operation.expectedCreatedRevision)) throw invalid('Modification de connecteur invalide.');
  const from = connectorAnchor(operation.from);
  const to = connectorAnchor(operation.to);
  const objectId = identifier(operation.objectId);
  const expected = requireRecord(operation.expected);
  const patch = requireRecord(operation.patch);
  if (from.objectId === to.objectId || !exactFields(expected, [field]) || !exactFields(patch, [field])) {
    throw invalid('Indiquez deux extrémités distinctes et un seul champ du connecteur.');
  }
  return { id, kind, objectType, objectId, expectedCreatedRevision: operation.expectedCreatedRevision,
    from, to, connectorField: field, expected: { [field]: connectorStyleValue(id, objectId, field, expected[field], false) },
    patch: { [field]: connectorStyleValue(id, objectId, field, patch[field], true) } };
}

function noteRemovalOperation(operation, supported) {
  const { kind, expectedCreatedRevision, observedRevision } = operation;
  if (!supported) throw invalid('Suppression de post-it indisponible.');
  if (kind === 'delete' && exactFields(operation, ['id', 'kind', 'objectId', 'expectedCreatedRevision', 'observedRevision'])
    && Number.isSafeInteger(expectedCreatedRevision) && Number.isSafeInteger(observedRevision) && observedRevision >= 0) {
    return { id: operationId(operation.id), kind, objectId: identifier(operation.objectId),
      expectedCreatedRevision, observedRevision, removeNote: true };
  }
  if ((kind === 'undo' || kind === 'redo') && operation.removeNote === true
    && exactFields(operation, ['id', 'kind', 'targetOperationId', 'removeNote'])) {
    return { id: operationId(operation.id), kind, targetOperationId: operationId(operation.targetOperationId), removeNote: true };
  }
  throw invalid('Suppression de post-it invalide.');
}

function visitorPen(object) {
  if (!exactFields(object, penFields) || !Array.isArray(object.points) || !object.points.length || object.points.length > visitorPenPointLimit
    || object.strokeWidth !== 2.5 || typeof object.color !== 'string' || !noteColorHex.test(object.color)
    || object.points.some(point => !exactFields(requireRecord(point), ['x', 'y']))) throw invalid('Tracé de stylo invalide.');
  const { id, type, x, y, w, h, points, color, strokeWidth } = boardObjectInput({ ...object, id: operationId(object.id) });
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  if (Math.min(...xs) !== 0 || Math.min(...ys) !== 0 || Math.max(...xs) !== w || Math.max(...ys) !== h) {
    throw invalid('La boîte du trait doit correspondre aux points confirmés.');
  }
  coordinate(x + w);
  coordinate(y + h);
  return { id, type, x, y, w, h, points, color, strokeWidth };
}

export function visitorNoteOperation(input, supportsFreeText = false, supportsBasicShapes = false, supportsShapeColors = false,
  supportsConnectors = false, supportsConnectorStyles = false, supportsNoteRemoval = false, supportsPen = false, supportsRoundNotes = false,
  supportsFreeTextStyle = false, supportsStickyTagsHistory = false, supportsStickyTagsCommand = false, supportsStickyStrokeHistory = false, supportsStickyStrokeCommand = false, supportsStickyStrokeWidthHistory = false, supportsStickyStrokeWidthCommand = false, supportsStickyShapeHistory = false, supportsStickyShapeCommand = false) {
  const operation = requireRecord(input);
  if (Object.hasOwn(operation, 'stickyAppearanceField')) {
    const field = operation.stickyAppearanceField;
    const historySupported = field === 'tags' ? supportsStickyTagsHistory : field === 'stroke' ? supportsStickyStrokeHistory : field === 'strokeWidth' ? supportsStickyStrokeWidthHistory : field === 'shape' && supportsStickyShapeHistory;
    if (!historySupported) throw invalid('Apparence du post-it indisponible.');
    if (['undo', 'redo'].includes(operation.kind) && exactFields(operation, ['id', 'kind', 'stickyAppearanceField', 'targetOperationId'])) {
      return { id: operationId(operation.id), kind: operation.kind, stickyAppearanceField: field, targetOperationId: operationId(operation.targetOperationId) };
    }
    const commandSupported = field === 'tags' ? supportsStickyTagsCommand : field === 'stroke' ? supportsStickyStrokeCommand : field === 'strokeWidth' ? supportsStickyStrokeWidthCommand : supportsStickyShapeCommand;
    if (commandSupported && operation.kind === 'update' && exactFields(operation, [...updateFields, 'stickyAppearanceField'])
      && Number.isSafeInteger(operation.expectedCreatedRevision)) {
      return { id: operationId(operation.id), kind: 'update', objectId: identifier(operation.objectId),
        expectedCreatedRevision: operation.expectedCreatedRevision, stickyAppearanceField: field,
        ...(field === 'tags' ? visitorStickyTagsValues(operation.expected, operation.patch)
          : field === 'stroke' ? visitorStickyStrokeValues(operation.expected, operation.patch)
          : field === 'strokeWidth' ? visitorStickyStrokeWidthValues(operation.expected, operation.patch) : visitorStickyShapeValues(operation.expected, operation.patch)) };
    }
    throw invalid('Modification des étiquettes du post-it indisponible.');
  }
  if (operation.kind === 'delete' || Object.hasOwn(operation, 'removeNote')) return noteRemovalOperation(operation, supportsNoteRemoval);
  if (Object.hasOwn(operation, 'connectorField')) return connectorStyleOperation(operation, supportsConnectors && supportsConnectorStyles);
  if (operation.kind === 'connect') {
    if (!supportsConnectors || !exactFields(operation, ['id', 'kind', 'connectorId', 'from', 'to'])) {
      throw invalid('Création de connecteur invalide.');
    }
    const from = connectorAnchor(operation.from);
    const to = connectorAnchor(operation.to);
    if (from.objectId === to.objectId) throw invalid('Reliez deux objets distincts.');
    return { id: operationId(operation.id), kind: 'connect', connectorId: operationId(operation.connectorId), from, to };
  }
  const { objectType, shapeColor } = operation;
  const typed = Object.hasOwn(operation, 'objectType');
  const isText = objectType === 'text';
  const isShape = isVisitorBasicShapeType(objectType);
  const isConnector = objectType === 'connector';
  const isPen = objectType === 'pen';
  if (typed && !((isText && supportsFreeText) || (isShape && supportsBasicShapes) || (isConnector && supportsConnectors) || (isPen && supportsPen))) {
    throw invalid('Type de contribution invalide.');
  }
  const changesColor = Object.hasOwn(operation, 'shapeColor');
  if (changesColor && !(isShape && supportsBasicShapes && supportsShapeColors && isVisitorShapeColorField(shapeColor))) {
    throw invalid('Propriété de couleur invalide.');
  }
  const changesFreeTextStyle = Object.hasOwn(operation, 'freeTextStyle');
  if (changesFreeTextStyle && !(isText && supportsFreeText && supportsFreeTextStyle && operation.freeTextStyle === true)) {
    throw invalid('Le style de cette zone de texte n’est pas disponible.');
  }
  const type = { ...(typed && { objectType }), ...(changesColor && { shapeColor }), ...(changesFreeTextStyle && { freeTextStyle: true }) };
  const markers = Object.keys(type);
  const matches = fields => exactFields(operation, markers.length ? [...fields, ...markers] : fields);
  if ((operation.kind === 'undo' || operation.kind === 'redo') && matches(['id', 'kind', 'targetOperationId'])) {
    return { id: operationId(operation.id), kind: operation.kind, targetOperationId: operationId(operation.targetOperationId), ...type };
  }
  if (isConnector) throw invalid('Seules la création et les actions d’historique sont disponibles pour ce connecteur.');
  if (isPen) throw invalid('La visite permet de créer un trait ou de reprendre son historique.');
  if (operation.kind === 'rich-text' && !isShape && !changesFreeTextStyle && matches(richFields)) {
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
    if (supportsPen && object.type === 'pen') return { id: operationId(operation.id), kind: 'create', object: visitorPen(object) };
    if (supportsBasicShapes && isVisitorBasicShapeType(object.type)) {
      return { id: operationId(operation.id), kind: 'create', object: basicShape(object) };
    }
    const hasColor = Object.hasOwn(object, 'color');
    const round = supportsRoundNotes && object.type === 'sticky' && object.shape === 'ellipse';
    const fields = hasColor ? [...createFields, 'color'] : createFields;
    const allowed = object.type === 'sticky' || (object.type === 'text' && supportsFreeText && !hasColor);
    if (!allowed || !exactFields(object, round ? [...fields, 'shape'] : fields)) {
      throw invalid('Création de note invalide.');
    }
    const id = operationId(operation.id);
    const validated = boardObjectInput({ ...object, id: operationId(object.id), text: noteText(object.text) });
    const { id: objectId, type, x, y, w, h, text, color } = validated;
    return { id, kind: 'create', object: { id: objectId, type, x, y, w, h, text, ...(hasColor && { color }),
      ...(round && { shape: 'ellipse' }) } };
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
  if (changesFreeTextStyle) {
    return { id, kind: 'update', objectId, expectedCreatedRevision, ...visitorTextStyleValues(id, objectId, expected, patch), ...type };
  }
  if (changesColor) {
    const next = patch[shapeColor];
    if (!exactFields(expected, [shapeColor]) || !exactFields(patch, [shapeColor]) || typeof next !== 'string' || !noteColorHex.test(next)) {
      throw invalid('Indiquez la couleur attendue et une nouvelle couleur hexadécimale pour cette propriété.');
    }
    const previous = expected[shapeColor] === null ? null
      : operationInput({ id, kind: 'update', objectId, patch: { [shapeColor]: expected[shapeColor] } }).patch[shapeColor];
    return { id, kind: 'update', objectId, expectedCreatedRevision, expected: { [shapeColor]: previous }, patch: { [shapeColor]: next }, ...type };
  }
  if (!isShape && exactFields(expected, ['text']) && exactFields(patch, ['text'])) {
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
    return { id, kind: 'update', objectId, expectedCreatedRevision, expected: previous, patch: next, ...type };
  }
  if (isShape) throw invalid('Seules la position et les dimensions de cette forme peuvent être modifiées.');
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
    return { id, kind: 'update', objectId, expectedCreatedRevision, ...visitorTextStyleValues(id, objectId, expected, patch) };
  }
  throw invalid('Indiquez les valeurs actuelles et les nouvelles valeurs du post-it.');
}
