import { createHash } from 'node:crypto';
import { hasRichTextLinks, normalizeEditableLabelFormat, projectEditableLabelFormat, restoreEditableLabelLinks } from './board-rich-text.mjs';
import { omitDefaultFrameAppearance } from './frame-appearance.mjs';
import { visitorCreationFields, visitorEditableFields, visitorFormattedTypes, visitorGeometryFields, visitorRemovableFields,
  visitorStickyAppearanceFields } from './visitor-edit-fields.mjs';
import { boardObjectInput, identifier, invalid, RequestError, requireRecord, signature, validateObjectFields } from './validation.mjs';
import { isWorkshopShapeTool } from './workshop-tools.mjs';

/**
 * Modifications ordinaires du tableau ouvertes à un invité : créer, modifier, supprimer, à un ou plusieurs objets.
 * La liste des types et des champs est fermée : tout ce qui n’y figure pas est refusé, même bien formé.
 */
export const visitorEditHistoryType = 'edit';
export const visitorEditLimit = 200;
export const visitorEditBodyLimit = 1024 * 1024;
const boardByteLimit = 12 * 1024 * 1024;
const lineTypes = new Set(['connector', 'line', 'arrow']);
const textFormats = { lists: true, links: false };
const has = Object.hasOwn;

const refusedField = () => new RequestError(403, 'visitor_edit_refused', 'Cette modification n’est pas ouverte aux visiteurs.');
const changed = () => new RequestError(409, 'visitor_edit_changed', 'Un objet a changé depuis votre dernière lecture.');
const missing = () => new RequestError(404, 'visitor_edit_unavailable', 'Cet objet n’est plus sur le tableau.');
const protectedObject = () => new RequestError(409, 'visitor_edit_protected', 'Cet objet est protégé pendant votre visite.');
const historyConflict = () => new RequestError(409, 'visitor_history_conflict', 'Un objet a changé depuis cette contribution.');

function exact(input, fields) {
  const record = requireRecord(input);
  const keys = Object.keys(record);
  if (keys.length !== fields.length || fields.some(field => !has(record, field))) throw invalid('Modification de visiteur invalide.');
  return record;
}

function generation(value) {
  // Les objets d’un tableau importé portent une version négative.
  if (!Number.isSafeInteger(value)) throw invalid('Version d’objet invalide.');
  return value;
}

function creationInput(input) {
  const formatted = has(requireRecord(input), 'format');
  const { object: raw, format } = exact(input, ['kind', 'object', ...(formatted ? ['format'] : [])]);
  const type = requireRecord(raw).type;
  const allowed = visitorCreationFields.get(type);
  if (!allowed) throw refusedField();
  const fields = {};
  for (const [field, value] of Object.entries(raw)) {
    if (!allowed.has(field)) throw refusedField();
    // Une racine de carte mentale se reconnaît à son parent nul.
    if (value !== null && value !== undefined || field === 'mindMapParentId') fields[field] = value;
  }
  const object = boardObjectInput(fields);
  if (type === 'image' && !object.url) throw invalid('Importez un fichier image depuis votre appareil.');
  if (formatted && !visitorFormattedTypes.has(type)) throw refusedField();
  return { kind: 'create', object, ...(formatted && { format: normalizeEditableLabelFormat(format, object.text ?? null, textFormats) }) };
}

function updateInput(input) {
  const proposesArea = has(requireRecord(input), 'frameParentId');
  const { objectId, createdRevision, expected, patch, frameParentId } = exact(input,
    ['kind', 'objectId', 'createdRevision', 'expected', 'patch', ...(proposesArea ? ['frameParentId'] : [])]);
  const fields = Object.keys(requireRecord(patch));
  if (!fields.length || !exactKeys(expected, fields)) throw invalid('Indiquez l’état actuel de chaque champ modifié.');
  const written = {};
  for (const field of fields) {
    if (patch[field] === null) {
      if (!visitorRemovableFields.has(field)) throw refusedField();
    } else written[field] = patch[field];
  }
  const values = validateObjectFields(written);
  return { kind: 'update', objectId: identifier(objectId), createdRevision: generation(createdRevision), expected,
    patch: Object.fromEntries(fields.map(field => [field, patch[field] === null ? null : values[field]])),
    ...(proposesArea && { frameParentId: frameParentId === null ? null : identifier(frameParentId) }) };
}

const textValue = value => value === null ? null : validateObjectFields({ text: value }).text;

function textInput(input) {
  // La hauteur d’une zone de texte suit son contenu et part dans le même geste.
  const grows = has(requireRecord(input), 'h');
  const { objectId, createdRevision, expected, text, format, h } = exact(input,
    ['kind', 'objectId', 'createdRevision', 'expected', 'text', 'format', ...(grows ? ['h'] : [])]);
  const state = (content, style) => {
    const value = textValue(content);
    return { text: value, format: normalizeEditableLabelFormat(style, value, textFormats) };
  };
  const observed = exact(expected, ['text', 'format']);
  return { kind: 'text', objectId: identifier(objectId), createdRevision: generation(createdRevision),
    expected: state(observed.text, observed.format), next: { ...state(text, format), ...(grows && { h: validateObjectFields({ h }).h }) } };
}

function exactKeys(input, fields) {
  return Object.keys(requireRecord(input)).length === fields.length && fields.every(field => has(input, field));
}

export function isVisitorEdit(input) {
  return Boolean(input && typeof input === 'object' && (input.kind === 'edit' || input.edit === true));
}

export function visitorEditInput(input) {
  const { id, kind } = requireRecord(input);
  if (kind === 'undo' || kind === 'redo') {
    const { edit, targetOperationId } = exact(input, ['id', 'kind', 'edit', 'targetOperationId']);
    if (edit !== true) throw invalid('Reprise d’historique invalide.');
    return { id: identifier(id), kind, edit, targetOperationId: identifier(targetOperationId) };
  }
  const { operations } = exact(input, ['id', 'kind', 'operations']);
  if (kind !== 'edit' || !Array.isArray(operations) || !operations.length || operations.length > visitorEditLimit) {
    throw invalid('Modification de visiteur invalide.');
  }
  const seen = new Set();
  return { id: identifier(id), kind, operations: operations.map(operation => {
    const kindOf = requireRecord(operation).kind;
    const next = kindOf === 'create' ? creationInput(operation) : kindOf === 'update' ? updateInput(operation)
      : kindOf === 'text' ? textInput(operation) : kindOf === 'delete'
      ? { ...exact(operation, ['kind', 'objectId', 'createdRevision']), objectId: identifier(operation.objectId),
        createdRevision: generation(operation.createdRevision) } : undefined;
    if (!next) throw invalid('Modification de visiteur invalide.');
    const objectId = next.objectId ?? next.object.id;
    if (seen.has(objectId)) throw invalid('Une modification ne vise un objet qu’une fois.');
    seen.add(objectId);
    return next;
  }) };
}

/** Identifiant stable de chaque écriture d’un même geste : une reprise du même envoi retrouve les mêmes reçus. */
export function visitorEditOperationId(id, index) {
  if (index === 0) return id;
  const hex = createHash('sha256').update(JSON.stringify(['visitor-edit', id, index])).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Objets qu’un invité peut modifier. Les verrous d’animateur et les copies liées sont vérifiés à part, ligne par ligne. */
export function isVisitorEditable(object) {
  return Boolean(object && visitorEditableFields.has(object.type) && !object.locked && !object.cardDependency
    && !object.prototypeControl && !object.prototypeTargetId && !object.prototypeBranch && !object.attachmentId);
}

export function createVisitorEdits({ db, objectById, updateRevision, writeSceneOperation, revisionTime, boardRichText, deletedObjects,
  facilitatorLocks, boardSyncedCopies, frameHierarchy, boardCanvasBounds, workshopTools, hasComments, isReferenced, isLinkedStep,
  areaAround, areaHolds, managedByGrid, gridAreaManaged, objectReplaced, syncedCopyReadOnly, gridPermitRequired }) {
  const groupTaken = db.prepare(`SELECT 1 FROM board_objects WHERE board_id = ? AND deleted = 0
    AND json_extract(payload, '$.groupId') = ? LIMIT 1`);

  const boardBytes = db.prepare('SELECT coalesce(sum(length(CAST(payload AS BLOB))), 0) AS bytes FROM board_objects WHERE board_id = ? AND deleted = 0');

  function live(boardId, objectId) {
    const row = objectById.get(boardId, objectId);
    return row && !row.deleted ? { object: JSON.parse(row.payload), createdRevision: row.created_revision } : undefined;
  }

  function target(boardId, objectId, createdRevision) {
    const found = live(boardId, objectId);
    if (!found) throw missing();
    if (found.createdRevision !== createdRevision) throw objectReplaced();
    facilitatorLocks.requireMutable(boardId, objectId);
    if (found.object.locked) throw new RequestError(409, 'object_locked', 'Cet objet est verrouillé.');
    if (boardSyncedCopies.isLinked(boardId, objectId, createdRevision)) throw syncedCopyReadOnly();
    if (!isVisitorEditable(found.object)) throw protectedObject();
    return found.object;
  }

  function requireTool(boardId, type) {
    const tools = workshopTools.read(boardId);
    if (tools.active && (type === 'pen' && !tools.drawing || type === 'image' && !tools.images || isWorkshopShapeTool(type) && !tools.shapes)) {
      throw new RequestError(409, 'visitor_tool_unavailable', 'L’animateur a désactivé cet outil sur ce tableau.');
    }
  }

  function fits(boardId, { x, y, w, h, type, strokeWidth }) {
    const { bounds } = boardCanvasBounds.read(boardId);
    if (!bounds) return true;
    const ink = type === 'pen' ? (strokeWidth ?? 0) / 2 : 0;
    const left = Math.min(x, x + w) - ink;
    const top = Math.min(y, y + h) - ink;
    return left >= -bounds.width / 2 && top >= -bounds.height / 2
      && left + Math.abs(w) + 2 * ink <= bounds.width / 2 && top + Math.abs(h) + 2 * ink <= bounds.height / 2;
  }
  const outside = () => new RequestError(409, 'visitor_edit_bounds', 'Déposez l’objet entièrement dans le canevas.');

  /** Une zone n’enregistre pas ses réglages d’origine : y revenir laisse le champ absent. */
  function holds(object, field, value) {
    const stored = { ...object, [field]: value };
    if (object.type === 'frame') omitDefaultFrameAppearance(stored);
    return signature(object[field] ?? null) === signature(stored[field] ?? null);
  }

  function requireAnchor(boardId, objectId) {
    const found = live(boardId, objectId);
    if (!found || lineTypes.has(found.object.type) || found.object.type === 'pen') {
      throw new RequestError(404, 'visitor_connector_anchor_unavailable', 'Cette extrémité n’est plus disponible.');
    }
    facilitatorLocks.requireMutable(boardId, objectId);
    if (found.object.locked) throw new RequestError(409, 'object_locked', 'Cette extrémité est verrouillée.');
    if (boardSyncedCopies.isLinked(boardId, objectId, found.createdRevision)) throw syncedCopyReadOnly();
  }

  function noteState(boardId, objectId, object, createdRevision) {
    return createHash('sha256').update(signature({ object, format: boardRichText.read(boardId, objectId, createdRevision) ?? null })).digest('hex');
  }

  /** Un objet reste dans sa zone tant qu’il y tient ; il entre dans une autre si le navigateur la propose et si elle le contient. */
  function followedArea(boardId, object, next, proposal) {
    const current = object.frameParentId ?? null;
    const kept = current !== null && proposal !== null && areaAround(boardId, current, next) ? current : null;
    return proposal && proposal !== current && areaHolds(boardId, proposal, next) ? proposal : kept;
  }

  /** `format` : `undefined` laisse la mise en forme intacte, `null` la retire. */
  function commit(session, revision, operation, createdRevision, before, options = {}, format) {
    const { id: boardId } = session;
    const time = revisionTime();
    const objectId = operation.objectId ?? operation.object.id;
    const write = () => writeSceneOperation(boardId, null, operation, revision, time, { requireUnlocked: true, visitorEdit: true,
      captureForRecovery: operation.kind === 'delete', ...options });
    try {
      if (format !== undefined) {
        boardRichText.withPermit(boardId, objectId, () => {
          write();
          boardRichText.write(boardId, objectId, createdRevision, format);
        });
      } else if (operation.expectedFrameLayout) boardRichText.withPermit(boardId, objectId, write);
      else write();
    } catch (error) {
      if (error?.code === 'ERR_SQLITE_ERROR' && error.message === gridPermitRequired) throw gridAreaManaged();
      throw error;
    }
    updateRevision.run(revision, time, boardId);
    const { expectedCreatedRevision, expectedFrameLayout, expectedText, expectedImageAlt, ...broadcast } = operation;
    return { operation: broadcast, broadcast, objectId, createdRevision, revision, time, before, textFormat: format };
  }

  function create(session, revision, id, source, { shared = new Set(), recovery, format } = {}) {
    const { id: boardId } = session;
    const { frameParentId, groupId, ...object } = source;
    if (!recovery) {
      requireTool(boardId, object.type);
      // Un tableau que les visiteurs ne pourraient plus ouvrir n’accepte plus leurs images.
      if (object.type === 'image' && boardBytes.get(boardId).bytes + object.url.length > boardByteLimit) {
        throw new RequestError(409, 'visitor_board_full', 'Ce tableau ne peut plus recevoir d’image par ce lien.');
      }
      if (!fits(boardId, object)) throw outside();
      for (const field of ['fromId', 'toId']) if (object[field]) requireAnchor(boardId, object[field]);
    }
    if (groupId && (recovery || shared.has(groupId))) object.groupId = groupId;
    if (frameParentId && areaHolds(boardId, frameParentId, object)) object.frameParentId = frameParentId;
    const written = commit(session, revision, { id, kind: 'create', object }, revision, null,
      frameParentId && recovery ? { restoredFrameParents: new Set([frameParentId]) } : undefined, format);
    // Le style par passage est gardé avec la création : l’annuler puis la rétablir le rend.
    return !format || recovery ? written
      : { ...written, operation: { ...written.operation, visitorFormat: boardRichText.read(boardId, object.id, revision) ?? null } };
  }

  function update(session, revision, id, object, createdRevision, patch, proposal) {
    const { id: boardId } = session;
    const moves = visitorGeometryFields.some(field => has(patch, field));
    if (moves && (object.gridArea || managedByGrid(boardId, object))) throw gridAreaManaged();
    const next = { ...object, ...patch };
    if (moves && !fits(boardId, next) && fits(boardId, object)) throw outside();
    const parent = object.frameParentId ?? null;
    const area = (moves || proposal !== undefined) && !managedByGrid(boardId, object) ? followedArea(boardId, object, next, proposal) : parent;
    const applied = area === parent ? patch : { ...patch, frameParentId: area };
    const operation = { id, kind: 'update', objectId: object.id, patch: applied,
      ...(has(patch, 'text') && object.type === 'table' && { expectedText: object.text ?? null }),
      ...(has(patch, 'imageAlt') && { expectedImageAlt: object.imageAlt ?? null }),
      ...(area !== parent && { expectedFrameLayout: { x: object.x, y: object.y, parentId: parent } }) };
    const before = Object.fromEntries(Object.keys(applied).map(field => [field, object[field] ?? null]));
    return commit(session, revision, operation, createdRevision, before, object.type === 'frame' ? { validatedFrameBatch: true } : undefined);
  }

  const labelState = (object, canonical) => ({ text: object.text ?? null, format: projectEditableLabelFormat(canonical, textFormats) });

  /** Texte et mise en forme d’un seul tenant. Les liens restent cachés à l’invité et ne peuvent pas être déplacés. */
  function write(session, revision, id, object, createdRevision, expected, next, conflict = changed) {
    const { id: boardId } = session;
    if (!visitorFormattedTypes.has(object.type)) throw refusedField();
    const canonical = boardRichText.read(boardId, object.id, createdRevision);
    const before = labelState(object, canonical);
    if (signature(before) !== signature({ text: expected.text, format: expected.format })) throw conflict();
    if (before.text !== next.text && hasRichTextLinks(canonical)) {
      throw new RequestError(409, 'visitor_rich_text_read_only', 'Ce texte contient un lien : seul son style peut changer pendant la visite.');
    }
    const format = restoreEditableLabelLinks(canonical, next.format, next.text);
    const { h } = next;
    // Une hauteur changée depuis par quelqu’un d’autre reste la sienne ; hors du canevas, le texte passe sans elle.
    const grows = object.type === 'text' && h !== undefined && h !== object.h && (expected.h ?? object.h) === object.h
      && (fits(boardId, { ...object, h }) || !fits(boardId, object));
    if (grows) before.h = object.h;
    const patch = { ...(before.text !== next.text && { text: next.text }), ...(grows && { h }) };
    const written = commit(session, revision, { id, kind: 'update', objectId: object.id, patch }, createdRevision, before, {
      richTextEdit: true, noteFormatChanged: signature(canonical ?? null) !== signature(format ?? null), visitorRichTextReset: patch.text === null }, format);
    return { ...written, operation: { ...written.operation, visitorText: next }, textFormat: format ?? null };
  }

  function remove(session, revision, id, object, createdRevision, expectedState) {
    const { id: boardId } = session;
    if (isReferenced(boardId, [object.id]) || isLinkedStep(boardId, object.id, createdRevision) || hasComments(boardId, object.id, createdRevision)) {
      throw new RequestError(409, 'visitor_edit_referenced', 'Un commentaire ou un autre objet dépend encore de cet objet.');
    }
    const state = noteState(boardId, object.id, object, createdRevision);
    if (expectedState !== undefined && state !== expectedState) throw historyConflict();
    const written = commit(session, revision, { id, kind: 'delete', objectId: object.id, expectedCreatedRevision: createdRevision },
      createdRevision, { noteState: state });
    // Rien n’est supprimé par un invité sans pouvoir être rétabli.
    if (!deletedObjects.find(boardId, revision)) throw protectedObject();
    return written;
  }

  function depth(boardId, object, created, parent, limit) {
    let level = 0;
    for (let id = object[parent]; id && level < limit; level++) id = (created.get(id) ?? live(boardId, id)?.object)?.[parent];
    return level;
  }

  /**
   * Les zones avant leur contenu, une branche de carte après son parent, les connecteurs après leurs extrémités ;
   * l’inverse pour les suppressions, afin que l’annulation, qui reprend le geste à l’envers, retrouve toujours le parent d’abord.
   */
  function ordered(boardId, operations) {
    const created = new Map(operations.filter(({ kind }) => kind === 'create').map(({ object }) => [object.id, object]));
    const rank = operation => {
      const object = operation.object ?? live(boardId, operation.objectId)?.object;
      if (!object) return 0;
      const zone = object.type === 'frame';
      const level = zone ? depth(boardId, object, created, 'frameParentId', 32) : 0;
      const branch = object.mindMapParentId ? depth(boardId, object, created, 'mindMapParentId', visitorEditLimit) / 1000 : 0;
      if (operation.kind === 'create') return zone ? level : lineTypes.has(object.type) ? 200 : 100 + branch;
      if (operation.kind === 'update' || operation.kind === 'text') return zone ? 300 + level : 400;
      return zone ? 800 - level : lineTypes.has(object.type) ? 500 : 600 - branch;
    };
    return operations.map((operation, index) => ({ operation, index, order: rank(operation) }))
      .sort((a, b) => a.order - b.order || a.index - b.index).map(({ operation }) => operation);
  }

  /** Une zone déplacée emporte tout son contenu : le geste entier est vérifié avant la première écriture. */
  function requireWholeAreas(boardId, updates) {
    const batch = new Map(updates.map(({ objectId, patch }) => [objectId, { patch, expectedFrameLayout: {} }]));
    for (const { objectId, object, patch } of updates) {
      if (object.type === 'frame') frameHierarchy.validateTranslation(boardId, object, patch, batch);
    }
  }

  function apply(session, { id, operations }, { appearance = false } = {}) {
    const { id: boardId } = session;
    const plan = ordered(boardId, operations).map(operation => {
      if (operation.kind === 'create') {
        const previous = objectById.get(boardId, operation.object.id);
        if (previous) throw objectReplaced();
        return operation;
      }
      const object = target(boardId, operation.objectId, operation.createdRevision);
      if (operation.kind === 'update') {
        const allowed = visitorEditableFields.get(object.type);
        for (const field of Object.keys(operation.patch)) {
          if (!allowed.has(field) && !(appearance && object.type === 'sticky' && visitorStickyAppearanceFields.has(field))) throw refusedField();
          if (signature(object[field] ?? null) !== signature(operation.expected[field])) throw changed();
        }
      }
      return { ...operation, object };
    });
    requireWholeAreas(boardId, plan.filter(({ kind }) => kind === 'update'));
    const groups = plan.filter(({ kind, object }) => kind === 'create' && object.groupId).map(({ object }) => object.groupId);
    const shared = new Set(groups.filter((group, index) => groups.indexOf(group) !== index && !groupTaken.get(boardId, group)));
    return plan.map(({ kind, object, format, createdRevision, patch, frameParentId, expected, next }, index) => {
      const revision = session.revision + index + 1;
      const operationId = visitorEditOperationId(id, index);
      if (kind === 'create') return create(session, revision, operationId, object, { shared, format: format ?? undefined });
      if (kind === 'update') return update(session, revision, operationId, object, createdRevision, patch, frameParentId);
      if (kind === 'text') return write(session, revision, operationId, object, createdRevision, expected, next);
      return remove(session, revision, operationId, object, createdRevision);
    });
  }

  function recover(session, revision, id, { objectId, generation: createdRevision, before, originalRevision, redoRevision }) {
    const { id: boardId } = session;
    const row = objectById.get(boardId, objectId);
    if (!row?.deleted || row.created_revision !== createdRevision) throw historyConflict();
    const deletionRevision = redoRevision ?? originalRevision;
    const cutoff = deletedObjects.now();
    const saved = deletedObjects.find(boardId, deletionRevision, cutoff);
    if (!saved || saved.object_id !== objectId) throw historyConflict();
    const object = JSON.parse(saved.payload);
    const format = boardRichText.readDeleted(boardId, deletionRevision, cutoff) ?? null;
    if (createHash('sha256').update(signature({ object, format })).digest('hex') !== before?.noteState) throw historyConflict();
    return create(session, revision, id, object, { recovery: true, format: format ?? undefined });
  }

  /** Annule ou rétablit une seule écriture. Un objet modifié depuis par quelqu’un d’autre n’est jamais écrasé. */
  function revertOne(session, revision, id, kind, step) {
    const { id: boardId } = session;
    const { objectId, generation: createdRevision, operation: source, before } = step;
    if (source.kind === 'delete') {
      return kind === 'undo' ? recover(session, revision, id, step)
        : remove(session, revision, id, target(boardId, objectId, createdRevision), createdRevision, before?.noteState);
    }
    if (source.kind === 'create' && kind === 'redo') {
      const row = objectById.get(boardId, objectId);
      if (!row?.deleted || row.created_revision !== createdRevision) throw historyConflict();
      const { groupId } = source.object;
      return create(session, revision, id, source.object, { shared: new Set(groupId ? [groupId] : []), format: source.visitorFormat ?? undefined });
    }
    const object = target(boardId, objectId, createdRevision);
    if (source.kind === 'create') {
      const format = boardRichText.read(boardId, objectId, createdRevision) ?? null;
      if (signature(object) !== signature(source.object) || signature(format) !== signature(source.visitorFormat ?? null)) throw historyConflict();
      return remove(session, revision, id, object, createdRevision);
    }
    if (source.visitorText) {
      const [from, to] = kind === 'undo' ? [source.visitorText, before] : [before, source.visitorText];
      return write(session, revision, id, object, createdRevision, from, to, historyConflict);
    }
    const { frameParentId: enteredArea, ...written } = source.patch;
    const { frameParentId: leftArea, ...previous } = before;
    const [expected, patch, area] = kind === 'undo' ? [written, previous, leftArea] : [previous, written, enteredArea];
    if (Object.entries(expected).some(([field, value]) => !holds(object, field, value))) throw historyConflict();
    return update(session, revision, id, object, createdRevision, patch, area);
  }

  const movesOnly = ({ operation }) => operation.kind === 'update' && !operation.visitorText;

  function revert(session, { id, kind }, steps) {
    const { id: boardId } = session;
    if (steps.every(movesOnly)) {
      requireWholeAreas(boardId, steps.map(({ objectId, generation: createdRevision, operation, before }) => {
        const { frameParentId, ...patch } = kind === 'undo' ? before : operation.patch;
        return { objectId, object: target(boardId, objectId, createdRevision), patch };
      }));
    }
    // Un geste commence par les zones ; le défaire à l’envers les laisserait sortir de leur contenu : elles passent d’abord.
    const order = steps.every(movesOnly)
      ? [...steps].sort((a, b) => a.originalRevision - b.originalRevision) : steps;
    return order.map((step, index) => ({ step,
      written: revertOne(session, session.revision + index + 1, visitorEditOperationId(id, index), kind, step) }));
  }

  return { apply, revert };
}
