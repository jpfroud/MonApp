import { gainsWordLinks, knownLinkedCells, requireKnownWordLinks, visitorTablePatch } from './table-extras.mjs';
import { createHash } from 'node:crypto';
import { carryHighlights, hasRichTextLinks, normalizeEditableLabelFormat, projectEditableLabelFormat, restoreEditableLabelLinks } from './board-rich-text.mjs';
import { highlightBytes } from './board-text-highlights.mjs';
import { fitsOnCanvas } from './canvas-area.mjs';
import { handRouteReach, shownBend } from './drawing-looks.mjs';
import { omitDefaultFrameAppearance } from './frame-appearance.mjs';
import { rotatedShapeBounds } from './shape-rotation.mjs';
import { scalesStroke, visitorCreationFields, visitorEditableFields, visitorFormattedTypes, visitorGeometryFields, visitorRemovableFields,
  visitorStickyAppearanceFields } from './visitor-edit-fields.mjs';
import { boardObjectInput, identifier, invalid, RequestError, requireRecord, objectSignature, signature, validateObjectFields } from './validation.mjs';

/**
 * Modifications ordinaires du tableau ouvertes à un invité : créer, modifier, supprimer, à un ou plusieurs objets.
 * La liste des types et des champs est fermée : tout ce qui n’y figure pas est refusé, même bien formé.
 */
export const visitorEditHistoryType = 'edit';
export const visitorEditLimit = 200;
export const visitorEditBodyLimit = 1024 * 1024;
/**
 * Au-delà de 16 Mio un visiteur n’ouvre plus le tableau, et au-delà de 10 000 objets ses versions automatiques s’arrêtent.
 * Les tailles sont celles de cette lecture. Un ajout s’arrête bien avant ; reprendre ou colorer garde une marge de plus.
 */
export const visitorBoardLimits = { added: { bytes: 14 * 1024 * 1024, objects: 9_000 }, restored: { bytes: 16 * 1024 * 1024 - 128 * 1024, objects: 9_900 } };
/** La lecture répète l’identifiant d’un objet dans ses droits, sa version et sa mise en forme. Ses nombres changent sans être recomptés. */
const readingCost = { ids: 4, object: 400 };
const lineTypes = new Set(['connector', 'line', 'arrow']);
const textFormats = { lists: true, links: false };
const has = Object.hasOwn;

const refusedField = () => new RequestError(403, 'visitor_edit_refused', 'Cette modification n’est pas ouverte aux visiteurs.');
const changed = () => new RequestError(409, 'visitor_edit_changed', 'Un objet a changé depuis votre dernière lecture.');
const missing = () => new RequestError(404, 'visitor_edit_unavailable', 'Cet objet n’est plus sur le tableau.');
const protectedObject = () => new RequestError(409, 'visitor_edit_protected', 'Cet objet est protégé pendant votre visite.');
const tableCellsHeld = () => new RequestError(409, 'visitor_table_cells', 'Les colonnes ou les cellules de ce tableau ont un format : elles se modifient avec un compte.');
const boardFull = () => new RequestError(409, 'visitor_board_full', 'Ce tableau a atteint la taille prévue pour ses visiteurs.');
const historyConflict = () => new RequestError(409, 'visitor_history_conflict', 'Un objet a changé depuis cette contribution.');

function exact(input, fields) {
  const record = requireRecord(input);
  const keys = Object.keys(record);
  if (keys.length !== fields.length || fields.some(field => !has(record, field))) throw invalid('Modification de visiteur invalide.');
  return record;
}

/** L’état attendu sert à comparer, jamais à écrire : il ne dépasse pas la profondeur d’un champ du tableau. */
function shallow(value, depth = 4) {
  return value === null || typeof value !== 'object' || depth > 0 && Object.values(value).every(item => shallow(item, depth - 1));
}

const weight = value => Buffer.byteLength(JSON.stringify(value ?? null));

/** Place qu’un geste ajoute au tableau : son contenu, et à part les réglages d’apparence. Déplacer n’en demande pas. */
function growth(operations) {
  const added = { content: 0, style: 0, objects: 0 };
  const size = (field, value) => value == null ? 0 : field.length + 4 + weight(value);
  for (const { kind, object, format, expected, next, patch } of operations) {
    if (kind === 'create') {
      added.objects++;
      added.content += weight(object) + weight(format) + readingCost.object + readingCost.ids * Buffer.byteLength(object.id ?? '');
    } else if (kind === 'text') added.content += Math.max(0, weight(next) - weight(expected));
    else if (kind === 'update') {
      for (const field of Object.keys(patch)) {
        if (visitorGeometryFields.includes(field)) continue;
        added[field === 'text' || field === 'points' ? 'content' : 'style'] += Math.max(0, size(field, patch[field]) - size(field, expected?.[field]));
      }
    }
  }
  return added;
}

/** Ce que coûte la lecture d’un tableau à un visiteur, au plus. */
export function readingWeight(db) {
  const contents = db.prepare(`SELECT count(*) AS objects, coalesce(sum(octet_length(payload) + ${readingCost.ids} * octet_length(id)), 0) AS bytes
    FROM board_objects WHERE board_id = ? AND deleted = 0`);
  const formats = db.prepare(`SELECT coalesce(sum(octet_length(rich.format)), 0) AS bytes FROM board_rich_text rich
    JOIN board_objects object ON object.board_id = rich.board_id AND object.id = rich.object_id AND object.created_revision = rich.created_revision
    WHERE rich.board_id = ? AND object.deleted = 0`);
  const highlights = db.prepare(`SELECT ${highlightBytes} AS bytes`);
  return boardId => {
    const { objects, bytes } = contents.get(boardId);
    return { objects, bytes: bytes + formats.get(boardId).bytes + highlights.get({ boardId }).bytes + readingCost.object * objects };
  };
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
  if (!fields.length || !exactKeys(expected, fields) || !shallow(expected)) throw invalid('Indiquez l’état actuel de chaque champ modifié.');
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
  facilitatorLocks, boardSyncedCopies, frameHierarchy, boardCanvasBounds, workshopTools, hasComments, isReferenced, isLinkedStep, hasCellRules,
  areaAround, areaHolds, areaTakesBack, managedByGrid, gridAreaManaged, plannerManaged, objectReplaced, syncedCopyReadOnly, gridPermitRequired, withGridPermits, coverGuard, requireCovered }) {
  // Le type du champ désigne l’index partiel des groupes : sans lui, chaque recherche relit tout le tableau.
  const tablesOf = db.prepare(`SELECT payload FROM board_objects WHERE board_id = ? AND deleted = 0 AND json_extract(payload, '$.type') = 'table'`);
  // Coupé puis recollé : un tableau retiré depuis peu a encore sa copie de secours, et ses liens restent ceux qu’un membre avait posés.
  const removedTables = db.prepare(`SELECT payload FROM board_object_preimages WHERE board_id = ? AND expires_at > ? AND json_extract(payload, '$.type') = 'table'`);
  const groupTaken = db.prepare(`SELECT 1 FROM board_objects WHERE board_id = ? AND deleted = 0
    AND json_type(payload, '$.groupId') = 'text' AND json_extract(payload, '$.groupId') = ? LIMIT 1`);
  // Un croquis se complète trait après trait : son groupe reste ouvert aux traits, tant qu’il n’a rien d’autre ni aucun verrou.
  const sketchTaken = db.prepare(`SELECT 1 FROM board_objects WHERE board_id = ? AND deleted = 0
    AND json_type(payload, '$.groupId') = 'text' AND json_extract(payload, '$.groupId') = ?
    AND (json_extract(payload, '$.type') <> 'pen' OR json_extract(payload, '$.locked') = 1) LIMIT 1`);
  const boardSize = readingWeight(db);
  const linkedFrom = db.prepare(`WITH targets AS (SELECT value FROM json_each(:ids))
    SELECT 1 FROM board_objects WHERE board_id = :boardId AND deleted = 0 AND id NOT IN targets AND (
      json_extract(payload, '$.fromId') IN targets OR json_extract(payload, '$.toId') IN targets
      OR json_extract(payload, '$.prototypeTargetId') IN targets
      OR EXISTS (SELECT 1 FROM json_each(payload, '$.prototypeBranch') branch WHERE branch.value IN targets)) LIMIT 1`);

  function live(boardId, objectId) {
    const row = objectById.get(boardId, objectId);
    return row && !row.deleted ? { object: JSON.parse(row.payload), createdRevision: row.created_revision } : undefined;
  }

  /** Colonnes typées ou cellules mises en forme : la page d’un invité ne les connaît pas et les effacerait en écrivant. */
  const holdsCells = (boardId, object, createdRevision) => object.type === 'table' && hasCellRules(boardId, object, createdRevision);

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

  /** Un tableau que ses visiteurs ne pourraient plus ouvrir n’accepte plus leurs ajouts. */
  function requireRoom(boardId, operations) {
    const { content, style, objects } = growth(operations);
    if (!content && !style && !objects) return;
    const size = boardSize(boardId);
    const limit = visitorBoardLimits[content || objects ? 'added' : 'restored'];
    if (size.bytes + content + style > limit.bytes || objects && size.objects + objects > limit.objects) throw boardFull();
  }

  const placeFields = new Set([...visitorGeometryFields, 'frameParentId']);
  /** Remettre un objet à sa place ne change que des nombres, déjà comptés au plus haut par `readingCost`. */
  const onlyMoves = ({ operation: { kind, patch }, textFormat }) => kind === 'update' && textFormat === undefined && Object.keys(patch).every(field => placeFields.has(field));

  /** Reprendre ce qu’on a retiré ne ferme jamais le tableau à ses visiteurs : au-delà, rien n’est écrit, même un signe à la fois. */
  function keepReadable(boardId, write, writes = written => [written]) {
    const size = boardSize(boardId);
    const written = write();
    const { bytes, objects } = boardSize(boardId);
    if (objects > size.objects && objects > visitorBoardLimits.restored.objects
      || bytes > size.bytes && bytes > visitorBoardLimits.restored.bytes && !writes(written).every(onlyMoves)) throw boardFull();
    return written;
  }

  /** Place réellement occupée : les coins d’un objet tourné, les deux bouts d’une ligne et le milieu de sa courbe, chaque point d’un trait et son épaisseur. */
  function footprint(boardId, object) {
    const { x, y, w, h, type, points, strokeWidth } = object;
    const box = rotatedShapeBounds({ ...object, x: Math.min(x, x + w), y: Math.min(y, y + h), w: Math.abs(w), h: Math.abs(h) });
    const area = { left: box.x, top: box.y, right: box.x + box.w, bottom: box.y + box.h };
    // Après ses deux bouts, une ligne garde ses attaches ; les points d’un tableau de cellules portent son style.
    const traced = type === 'pen' ? points : lineTypes.has(type) ? points?.slice(0, 2) : undefined;
    if (!traced) return area;
    for (const point of traced) {
      area.left = Math.min(area.left, x + point.x);
      area.top = Math.min(area.top, y + point.y);
      area.right = Math.max(area.right, x + point.x);
      area.bottom = Math.max(area.bottom, y + point.y);
    }
    const bend = traced.length === 2 && shownBend(object);
    if (bend) {
      const [start, end] = traced;
      const [dx, dy] = [end.x - start.x, end.y - start.y];
      const middle = { x: x + (start.x + end.x) / 2 + bend.x * dx - bend.y * dy, y: y + (start.y + end.y) / 2 + bend.x * dy + bend.y * dx };
      area.left = Math.min(area.left, middle.x);
      area.top = Math.min(area.top, middle.y);
      area.right = Math.max(area.right, middle.x);
      area.bottom = Math.max(area.bottom, middle.y);
    }
    if (traced.length === 2 && object.handRoute) {
      const [from, to] = [object.fromId, object.toId].map(id => id ? live(boardId, id)?.object : undefined);
      const reach = handRouteReach(object, traced[0], traced[1], from, to);
      area.left = Math.min(area.left, ...reach.x.map(value => x + value));
      area.top = Math.min(area.top, ...reach.y.map(value => y + value));
      area.right = Math.max(area.right, ...reach.x.map(value => x + value));
      area.bottom = Math.max(area.bottom, ...reach.y.map(value => y + value));
    }
    const ink = type === 'pen' ? (strokeWidth ?? 0) / 2 : 0;
    return { left: area.left - ink, top: area.top - ink, right: area.right + ink, bottom: area.bottom + ink };
  }

  function fits(boardId, object) {
    const { bounds } = boardCanvasBounds.read(boardId);
    const { left, top, right, bottom } = footprint(boardId, object);
    // Une rotation laisse d’infimes restes de calcul au bord du canevas.
    return fitsOnCanvas(bounds, { x: left, y: top, w: right - left, h: bottom - top }, 1e-6);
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

  const stateOf = (object, format) => createHash('sha256').update(signature({ object, format: format ?? null })).digest('hex');

  /** Rien de ce qu’un geste retire ne sert encore ailleurs. Un même contrôle vaut pour tout le geste. */
  function requireUnused(boardId, ids) {
    if (ids.length && (linkedFrom.get({ boardId, ids: JSON.stringify(ids) }) || isReferenced(boardId, ids))) {
      throw new RequestError(409, 'visitor_edit_referenced', 'Un commentaire ou un autre objet dépend encore de cet objet.');
    }
  }

  /** Rien n’est supprimé par un invité sans pouvoir être rétabli en entier : la corbeille garde un nombre limité d’objets. */
  function requireRecoverable(boardId, written) {
    const removals = written.filter(({ kept }) => kept);
    if (!removals.length) return;
    const cutoff = deletedObjects.now();
    if (removals.some(({ objectId, revision, kept }) => deletedObjects.latestRevision(boardId, objectId, cutoff) !== revision
      || kept.formatted && !boardRichText.readDeleted(boardId, revision, cutoff))) {
      throw new RequestError(409, 'visitor_edit_unrecoverable', 'Supprimez moins d’objets à la fois : au-delà, la suppression ne pourrait pas être annulée.');
    }
  }

  /** Un objet reste dans sa zone tant qu’il y tient ; il entre dans une autre si le navigateur la propose et si elle le contient. */
  function followedArea(boardId, object, next, proposal, scaledIds) {
    const current = object.frameParentId ?? null;
    // Étiré avec sa zone, un objet collé au bord peut en dépasser d’un arrondi, et un texte grandir un peu plus : son milieu suffit.
    const seen = scaledIds?.has(object.id) && scaledIds.has(current) ? { ...next, x: next.x + next.w / 2, y: next.y + next.h / 2, w: 0, h: 0 } : next;
    const kept = current !== null && proposal !== null && areaAround(boardId, current, seen) ? current : null;
    return proposal && proposal !== current && areaHolds(boardId, proposal, next) ? proposal : kept;
  }

  /** `format` : `undefined` laisse la mise en forme intacte, `null` la retire. */
  function commit(session, revision, operation, createdRevision, before, options = {}, format) {
    const { id: boardId } = session;
    const time = revisionTime();
    const objectId = operation.objectId ?? operation.object.id;
    if (plannerManaged(boardId, operation)) throw gridAreaManaged();
    const { carried, ...writeOptions } = options;
    let changes;
    const store = () => changes = writeSceneOperation(boardId, null, operation, revision, time, { requireUnlocked: true, visitorEdit: true,
      captureForRecovery: false, coverGuard: session.curtain, ...writeOptions });
    const write = () => carried ? withGridPermits(boardId, [objectId], store) : store();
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
    return { operation: broadcast, broadcast, objectId, createdRevision, revision, time, before, textFormat: format,
      ...(changes?.returnedBackground && { returnedBackground: changes.returnedBackground }), ...(changes?.returnedStep && { returnedStep: true }) };
  }

  /** Les anciennes commandes, gardées pour les pages déjà ouvertes, ne sortent pas plus un objet du canevas que la commande générale. */
  function requireInside(boardId, { kind, object, objectId, patch }) {
    if (kind === 'create' && !fits(boardId, object)) throw outside();
    if (kind !== 'update' || !visitorGeometryFields.some(field => has(patch, field))) return;
    const current = live(boardId, objectId)?.object;
    if (current && fits(boardId, current) && !fits(boardId, { ...current, ...patch })) throw outside();
  }

  function create(session, revision, id, source, { shared = new Set(), recovery, repeated, format } = {}) {
    const { id: boardId } = session;
    const { frameParentId, groupId, ...object } = source;
    if (!recovery) {
      // Remettre ce qui était là n’est pas se servir de l’outil : même règle que pour un membre.
      if (!repeated) workshopTools.requireVisitorCreation(boardId, object);
      if (!fits(boardId, object)) throw outside();
      for (const field of ['fromId', 'toId']) if (object[field]) requireAnchor(boardId, object[field]);
    }
    if (groupId && (recovery || shared.has(groupId) || object.type === 'pen' && !sketchTaken.get(boardId, groupId))) object.groupId = groupId;
    if (frameParentId && areaTakesBack(boardId, frameParentId, object)) object.frameParentId = frameParentId;
    // L’objet sort de la corbeille, identique : une grille retrouve ses colonnes typées même si sa zone a disparu depuis.
    const written = commit(session, revision, { id, kind: 'create', object }, revision, null,
      recovery ? { verifiedRecovery: true, ...(frameParentId && { restoredFrameParents: new Set([frameParentId]) }) } : undefined, format);
    // Le style par passage est gardé avec la création : l’annuler puis la rétablir le rend.
    return !format || recovery ? written
      : { ...written, operation: { ...written.operation, visitorFormat: boardRichText.read(boardId, object.id, revision) ?? null } };
  }

  /**
   * Grilles que ce geste emporte avec la zone libre où elles sont posées, et leur contenu : tout glisse du même pas, rien d’autre ne change.
   * Seule façon pour un visiteur de déplacer une grille. `requireWholeAreas` a déjà vérifié que chaque zone part entière.
   */
  function carriedGrids(updates) {
    // Annulé, un bord commun peut dépasser d’un reste d’arrondi.
    const slack = 1e-6;
    const slides = ({ patch }) => Object.keys(patch).length > 0 && Object.keys(patch).every(field => field === 'x' || field === 'y');
    const step = ({ object, patch }) => ({ x: (patch.x ?? object.x) - object.x, y: (patch.y ?? object.y) - object.y });
    const frames = updates.filter(entry => entry.object.type === 'frame' && slides(entry));
    const carried = new Set();
    for (const { object: grid, patch } of frames) {
      if (!grid.gridArea) continue;
      const { x, y } = step({ object: grid, patch });
      if ((x || y) && frames.some(({ object: area, ...entry }) => !area.gridArea && area.x <= grid.x + slack && area.y <= grid.y + slack
        && area.x + area.w >= grid.x + grid.w - slack && area.y + area.h >= grid.y + grid.h - slack && frameHierarchy.sameStep(area, entry.patch, grid, patch))) carried.add(grid.id);
    }
    // Une zone d’abord, puis ce qu’elle tient, à tout niveau : chacun garde son rattachement.
    for (let known = 0; carried.size > known;) {
      known = carried.size;
      for (const { object, ...entry } of updates) if (carried.has(object.frameParentId) && slides(entry)) carried.add(object.id);
    }
    return carried;
  }

  const linkedWords = () => new RequestError(409, 'visitor_rich_text_read_only', 'Ce texte contient un lien : seul son style peut changer pendant la visite.');

  function update(session, revision, id, object, createdRevision, patch, proposal, carriedIds, scaledIds) {
    const { id: boardId } = session;
    const moves = visitorGeometryFields.some(field => has(patch, field));
    const carried = Boolean(carriedIds?.has(object.id));
    if (moves && !carried && (object.gridArea || managedByGrid(boardId, object))) throw gridAreaManaged();
    if (has(patch, 'text') && holdsCells(boardId, object, createdRevision)) throw tableCellsHeld();
    const next = { ...object, ...patch };
    const placed = moves || lineTypes.has(object.type) && ['points', 'bend', 'handRoute', 'lineRoute'].some(field => has(patch, field));
    if (placed && !fits(boardId, next) && fits(boardId, object)) throw outside();
    for (const field of ['fromId', 'toId']) if (patch[field] && patch[field] !== object[field]) requireAnchor(boardId, patch[field]);
    const parent = object.frameParentId ?? null;
    const area = (moves || proposal !== undefined) && !carried && !managedByGrid(boardId, object) ? followedArea(boardId, object, next, proposal, scaledIds) : parent;
    const applied = area === parent ? patch : { ...patch, frameParentId: area };
    const operation = { id, kind: 'update', objectId: object.id, patch: applied,
      ...(has(patch, 'text') && object.type === 'table' && { expectedText: object.text ?? null }),
      ...(has(patch, 'imageAlt') && { expectedImageAlt: object.imageAlt ?? null }),
      ...(area !== parent && { expectedFrameLayout: { x: object.x, y: object.y, parentId: parent } }) };
    const before = Object.fromEntries(Object.keys(applied).map(field => [field, object[field] ?? null]));
    return commit(session, revision, operation, createdRevision, before, { ...(object.type === 'frame' && { validatedFrameBatch: true }), ...(carried && { carried }) });
  }

  const labelState = (object, canonical) => ({ text: object.text ?? null, format: projectEditableLabelFormat(canonical, textFormats) });

  /**
   * Texte et mise en forme d’un seul tenant. Les liens restent cachés à l’invité et ne peuvent pas être déplacés ;
   * le surlignage se voit et suit le texte, sans pouvoir être changé.
   */
  function write(session, revision, id, object, createdRevision, expected, next, conflict = changed) {
    const { id: boardId } = session;
    if (!visitorFormattedTypes.has(object.type)) throw refusedField();
    const canonical = boardRichText.read(boardId, object.id, createdRevision);
    const before = labelState(object, canonical);
    if (signature(before) !== signature({ text: expected.text, format: expected.format })) throw conflict();
    if (before.text !== next.text && hasRichTextLinks(canonical)) {
      throw new RequestError(409, 'visitor_rich_text_read_only', 'Ce texte contient un lien : seul son style peut changer pendant la visite.');
    }
    const carried = carryHighlights(canonical, restoreEditableLabelLinks(canonical, next.format, next.text), next.text);
    const format = before.text === next.text ? carried : boardRichText.returning(boardId, object.id, createdRevision, carried, next.text);
    const { h } = next;
    // Une hauteur changée depuis par quelqu’un d’autre reste la sienne ; hors du canevas, le texte passe sans elle.
    const grows = object.type === 'text' && h !== undefined && h !== object.h && (expected.h ?? object.h) === object.h
      && (fits(boardId, { ...object, h }) || !fits(boardId, object));
    if (grows) before.h = object.h;
    const patch = { ...(before.text !== next.text && { text: next.text }), ...(grows && { h }) };
    const written = commit(session, revision, { id, kind: 'update', objectId: object.id, patch }, createdRevision, before, {
      richTextEdit: true, noteFormatChanged: signature(canonical ?? null) !== signature(format ?? null), visitorRichTextReset: patch.text === null }, format);
    return { ...written, operation: { ...written.operation, visitorText: next }, textFormat: format ?? null, objectType: object.type };
  }

  /** Retirer sa propre création se rétablit depuis le geste lui-même : la corbeille du tableau garde alors sa place. */
  function remove(session, revision, id, object, createdRevision, { expectedState, ownCreation = false, recoveryRoom } = {}) {
    const { id: boardId } = session;
    if (isLinkedStep(boardId, object.id, createdRevision) || hasComments(boardId, object.id, createdRevision)) {
      throw new RequestError(409, 'visitor_edit_referenced', 'Un commentaire ou un autre objet dépend encore de cet objet.');
    }
    const format = boardRichText.read(boardId, object.id, createdRevision);
    const state = stateOf(object, format);
    if (expectedState !== undefined && state !== expectedState) throw historyConflict();
    const written = commit(session, revision, { id, kind: 'delete', objectId: object.id, expectedCreatedRevision: createdRevision },
      createdRevision, { noteState: state }, { captureForRecovery: !ownCreation, recoveryRoom });
    return ownCreation ? written : { ...written, kept: { formatted: Boolean(format) } };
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

  /** Une étape masquée le reste : comme pour un membre, le geste entier passe sous le même rideau et se juge à la fin. */
  function behindCurtain(session, write) {
    const curtain = coverGuard(session.id, null);
    const written = write({ ...session, curtain });
    curtain?.check();
    return written;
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
          if (!allowed.has(field) && !(appearance && object.type === 'sticky' && visitorStickyAppearanceFields.has(field))
            && !(field === 'points' && scalesStroke(object, operation.patch))) throw refusedField();
          if (signature(object[field] ?? null) !== signature(operation.expected[field])) throw changed();
        }
      }
      return { ...operation, object };
    });
    const updates = plan.filter(({ kind }) => kind === 'update');
    requireWholeAreas(boardId, updates);
    const carried = carriedGrids(updates);
    const scaled = new Set(updates.filter(({ patch }) => has(patch, 'w') || has(patch, 'h')).map(({ objectId }) => objectId));
    requireRoom(boardId, operations);
    const groups = new Map();
    for (const { kind, object } of plan) if (kind === 'create' && object.groupId) groups.set(object.groupId, (groups.get(object.groupId) ?? 0) + 1);
    const shared = new Set([...groups].filter(([group, count]) => count > 1 && !groupTaken.get(boardId, group)).map(([group]) => group));
    const removed = plan.filter(({ kind }) => kind === 'delete').map(({ objectId }) => objectId);
    const recoveryRoom = {}; // Rien ne s’écrit entre deux suppressions qu’une autre suppression.
    let unused = false, knownLinks;
    const written = behindCurtain(session, guarded => plan.map(({ kind, object, format, createdRevision, patch, frameParentId, expected, next }, index) => {
      const revision = session.revision + index + 1;
      const operationId = visitorEditOperationId(id, index);
      if (kind === 'create') requireKnownWordLinks(object, () => knownLinks ??= knownLinkedCells([...tablesOf.all(boardId), ...removedTables.all(boardId, deletedObjects.now())].map(({ payload }) => JSON.parse(payload))), linkedWords);
      if (kind === 'create') return create(guarded, revision, operationId, object, { shared, format: format ?? undefined });
      if (kind === 'update') return update(guarded, revision, operationId, object, createdRevision, visitorTablePatch(patch, object, linkedWords), frameParentId, carried, scaled);
      if (kind === 'text') return write(guarded, revision, operationId, object, createdRevision, expected, next);
      // Les suppressions viennent en dernier : un connecteur détaché par le même geste ne retient plus son objet.
      if (!unused) requireUnused(boardId, removed);
      unused = true;
      return remove(guarded, revision, operationId, object, createdRevision, { recoveryRoom });
    }));
    requireRecoverable(boardId, written);
    return written;
  }

  /** Copie gardée de l’objet qu’un pas a supprimé, et son style. Un geste les lit toutes avant d’écrire. */
  function deletedCopy(boardId, cutoff, { originalRevision, redoRevision }) {
    const deletionRevision = redoRevision ?? originalRevision;
    const saved = deletedObjects.find(boardId, deletionRevision, cutoff);
    return { saved, cutoff, format: saved && (boardRichText.readDeleted(boardId, deletionRevision, cutoff) ?? null) };
  }

  function recover(session, revision, id, { objectId, generation: createdRevision, before }, { saved, cutoff, format }) {
    const { id: boardId } = session;
    const row = objectById.get(boardId, objectId);
    if (!row?.deleted || row.created_revision !== createdRevision) throw historyConflict();
    if (!saved || saved.object_id !== objectId) throw historyConflict();
    const object = JSON.parse(saved.payload);
    if (stateOf(object, format) !== before?.noteState) throw historyConflict();
    const { frameParentId: parent, ...alone } = object;
    requireCovered(boardId, object, parent && areaTakesBack(boardId, parent, object) ? object : alone, cutoff);
    return create(session, revision, id, object, { recovery: true, format: format ?? undefined });
  }

  /** Annule ou rétablit une seule écriture. Un objet modifié depuis par quelqu’un d’autre n’est jamais écrasé. */
  function revertOne(session, revision, id, kind, step, { recoveryRoom, copies, carried }) {
    const { id: boardId } = session;
    const { objectId, generation: createdRevision, operation: source, before } = step;
    if (source.kind === 'delete') {
      return kind === 'undo' ? recover(session, revision, id, step, copies.get(step))
        : remove(session, revision, id, target(boardId, objectId, createdRevision), createdRevision, { expectedState: before?.noteState, recoveryRoom });
    }
    if (source.kind === 'create' && kind === 'redo') {
      const row = objectById.get(boardId, objectId);
      if (!row?.deleted || row.created_revision !== createdRevision) throw historyConflict();
      const { groupId } = source.object;
      return create(session, revision, id, source.object, { shared: new Set(groupId ? [groupId] : []), repeated: true, format: source.visitorFormat ?? undefined });
    }
    const object = target(boardId, objectId, createdRevision);
    if (source.kind === 'create') {
      const format = boardRichText.read(boardId, objectId, createdRevision) ?? null;
      if (objectSignature(object) !== objectSignature(source.object) || signature(format) !== signature(source.visitorFormat ?? null)
        || holdsCells(boardId, object, createdRevision)) throw historyConflict();
      return remove(session, revision, id, object, createdRevision, { ownCreation: true });
    }
    if (source.visitorText) {
      const [from, to] = kind === 'undo' ? [source.visitorText, before] : [before, source.visitorText];
      return write(session, revision, id, object, createdRevision, from, to, historyConflict);
    }
    const { frameParentId: enteredArea, ...written } = source.patch;
    const { frameParentId: leftArea, ...previous } = before;
    const [expected, patch, area] = kind === 'undo' ? [written, previous, leftArea] : [previous, written, enteredArea];
    if (Object.entries(expected).some(([field, value]) => !holds(object, field, value))
      || has(patch, 'text') && holdsCells(boardId, object, createdRevision)) throw historyConflict();
    // Un geste venu d’une version d’avant n’a pas été contrôlé : rétabli, il n’ajoute aucun lien.
    if (kind === 'redo' && object.type === 'table' && has(patch, 'points') && gainsWordLinks(object, { ...object, ...patch })) throw historyConflict();
    // Le geste d’origine n’a écrit que le texte : les mots mis en forme depuis par un membre le suivent, ou l’annulation se refuse.
    const followed = has(patch, 'text') && !has(patch, 'points') ? visitorTablePatch(patch, object, historyConflict) : patch;
    return update(session, revision, id, object, createdRevision, followed, area, carried);
  }

  const movesOnly = ({ operation }) => operation.kind === 'update' && !operation.visitorText;
  const removes = kind => ({ operation }) => operation.kind === (kind === 'undo' ? 'create' : 'delete');

  function revert(session, { id, kind }, steps) {
    const { id: boardId } = session;
    const updates = steps.filter(movesOnly).map(({ objectId, generation: createdRevision, operation, before }) => {
      const { frameParentId, ...patch } = kind === 'undo' ? before : operation.patch;
      return { objectId, object: target(boardId, objectId, createdRevision), patch };
    });
    requireWholeAreas(boardId, updates);
    const carried = carriedGrids(updates);
    // Un geste commence par les zones ; le défaire à l’envers les laisserait sortir de leur contenu : ses déplacements gardent leur ordre.
    const moves = steps.filter(movesOnly).sort((a, b) => a.originalRevision - b.originalRevision);
    const order = steps.map(step => movesOnly(step) ? moves.shift() : step);
    const removed = steps.filter(removes(kind)).map(({ objectId }) => objectId);
    const cutoff = deletedObjects.now();
    const copies = new Map(kind === 'undo' ? steps.filter(({ operation }) => operation.kind === 'delete').map(step => [step, deletedCopy(boardId, cutoff, step)]) : []);
    const recoveryRoom = steps.every(({ operation }) => operation.kind === 'delete') ? {} : undefined;
    let unused = false;
    const written = keepReadable(boardId, () => behindCurtain(session, guarded => order.map((step, index) => {
      if (!unused && removes(kind)(step)) {
        requireUnused(boardId, removed);
        unused = true;
      }
      return { step, written: revertOne(guarded, session.revision + index + 1, visitorEditOperationId(id, index), kind, step, { recoveryRoom, copies, carried }) };
    })), entries => entries.map(({ written }) => written));
    requireRecoverable(boardId, written.map(entry => entry.written));
    return written;
  }

  /** Ce visiteur pourrait-il enregistrer un texte ici ? Mêmes refus que `write` et `update`, sans les dire. */
  function writesText(boardId, objectId, generation) {
    const found = live(boardId, objectId);
    return found?.createdRevision === generation && isVisitorEditable(found.object) && visitorEditableFields.get(found.object.type).has('text')
      && !holdsCells(boardId, found.object, generation) && !hasRichTextLinks(boardRichText.read(boardId, objectId, generation));
  }

  return { apply, revert, writesText, requireRoom, requireInside, keepReadable };
}
