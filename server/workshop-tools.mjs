import { coordinate, identifier, invalid, requireRecord, RequestError } from './validation.mjs';

const shapeTools = ['rect', 'ellipse', 'line', 'arrow', 'connector'];
export const workshopShapeBatchLimit = 32;

export function isWorkshopShapeTool(type) {
  return shapeTools.includes(type);
}

const workshopToolsSchema = `
  CREATE TABLE IF NOT EXISTS board_workshop_tools (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version > 0),
    active INTEGER NOT NULL CHECK (active IN (0, 1)),
    images INTEGER NOT NULL CHECK (images IN (0, 1)),
    drawing INTEGER NOT NULL CHECK (drawing IN (0, 1))
  ) STRICT, WITHOUT ROWID;

  CREATE TRIGGER IF NOT EXISTS board_workshop_tools_guard
  BEFORE INSERT ON board_operations
  WHEN EXISTS (
    SELECT 1 FROM board_workshop_tools t JOIN boards b ON b.id = t.board_id
    WHERE t.board_id = NEW.board_id AND t.active = 1 AND NEW.user_id <> b.owner_id
      AND (
        (json_extract(NEW.payload, '$.kind') = 'create' AND (
          (t.images = 0 AND json_extract(NEW.payload, '$.object.type') = 'image')
          OR (t.drawing = 0 AND json_extract(NEW.payload, '$.object.type') = 'pen')
        ))
        OR (t.images = 0 AND json_extract(NEW.payload, '$.kind') = 'update' AND json_type(NEW.payload, '$.patch.url') IS NOT NULL
          AND EXISTS (SELECT 1 FROM board_objects o WHERE o.board_id = NEW.board_id AND o.id = json_extract(NEW.payload, '$.objectId')
            AND o.deleted = 0 AND json_extract(o.payload, '$.type') = 'image'))
      )
  )
  BEGIN
    SELECT RAISE(ABORT, 'workshop_tool_restricted');
  END;
`;

export function initializeWorkshopTools(db) {
  db.exec(workshopToolsSchema);
  if (!db.prepare("SELECT 1 FROM pragma_table_info('board_workshop_tools') WHERE name = 'shapes'").get()) {
    db.exec('ALTER TABLE board_workshop_tools ADD COLUMN shapes INTEGER NOT NULL DEFAULT 1 CHECK (shapes IN (0, 1))');
  }
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'board_workshop_shape_copies' AND type = 'table'").get()) {
    db.exec(`
      CREATE TABLE board_workshop_shape_copies (
        board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        request_id TEXT NOT NULL, draft_scope TEXT NOT NULL, digest TEXT NOT NULL,
        source_id TEXT NOT NULL, source_generation INTEGER NOT NULL, object_id TEXT NOT NULL, revision INTEGER NOT NULL,
        format_digest TEXT, previous_id TEXT,
        PRIMARY KEY (board_id, user_id, request_id), UNIQUE (board_id, user_id, previous_id)
      ) STRICT, WITHOUT ROWID;
      DROP TRIGGER IF EXISTS board_workshop_shape_tools_guard;
    `);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS board_workshop_shape_batches (
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      request_id TEXT NOT NULL, draft_scope TEXT NOT NULL, digest TEXT NOT NULL,
      first_revision INTEGER NOT NULL, object_count INTEGER NOT NULL, previous_id TEXT,
      PRIMARY KEY (board_id, user_id, request_id), UNIQUE (board_id, user_id, previous_id)
    ) STRICT, WITHOUT ROWID;

    CREATE TRIGGER IF NOT EXISTS board_workshop_shape_tools_guard
    BEFORE INSERT ON board_operations
    WHEN json_extract(NEW.payload, '$.kind') = 'create'
      AND json_extract(NEW.payload, '$.object.type') IN (${shapeTools.map(type => `'${type}'`).join(', ')})
      AND EXISTS (SELECT 1 FROM board_workshop_tools t JOIN boards b ON b.id = t.board_id
        WHERE t.board_id = NEW.board_id AND t.active = 1 AND t.shapes = 0 AND NEW.user_id <> b.owner_id)
      AND NOT EXISTS (SELECT 1 FROM board_workshop_shape_copies c
        WHERE c.board_id = NEW.board_id AND c.user_id = NEW.user_id AND c.request_id = NEW.operation_id
          AND c.revision = NEW.revision AND c.object_id = json_extract(NEW.payload, '$.object.id'))
    BEGIN
      SELECT RAISE(ABORT, 'workshop_tool_restricted');
    END;
  `);
}

export function isWorkshopToolsState(value) {
  return Boolean(value && typeof value === 'object' && Number.isSafeInteger(value.version) && value.version >= 0
    && typeof value.active === 'boolean' && typeof value.images === 'boolean' && typeof value.drawing === 'boolean'
    && (!Object.hasOwn(value, 'shapes') || typeof value.shapes === 'boolean'));
}

export function workshopToolsProjection({ shapes, ...legacy }, includeShapes) {
  return includeShapes ? { ...legacy, shapes } : legacy;
}

export function workshopToolsInput(value, includeShapes) {
  const { expectedVersion, draftScope, active, images, drawing, shapes } = requireRecord(value);
  const selection = { active, images, drawing, ...(includeShapes && { shapes }) };
  if (Object.keys(value).length !== (includeShapes ? 6 : 5) || Object.hasOwn(value, 'shapes') !== includeShapes
    || !isWorkshopToolsState({ version: expectedVersion, ...selection })) {
    throw invalid('Les outils de l’atelier sont invalides.');
  }
  return { expectedVersion, draftScope: identifier(draftScope), ...selection };
}

function isLocalCopySource(object) {
  return Boolean(object && !object.frameParentId
    && !object.fromId && !object.toId && !Object.hasOwn(object, 'mindMapParentId') && !object.prototypeTargetId && !object.prototypeBranch
    && object.prototypeControl === undefined && !object.locked);
}

export function isWorkshopCopySource(object, allowGroup = false) {
  return isLocalCopySource(object) && (object.type === 'rect' || object.type === 'ellipse') && (allowGroup || !object.groupId);
}

export function isWorkshopMixedCopySource(object) {
  if (!isLocalCopySource(object) || object.rotation || object.rotationActive) return false;
  if (object.type === 'sticky') return !object.stickySketch?.length;
  if (object.type === 'text') return true;
  if (object.type === 'rect') return object.shape == null || ['rectangle', 'rounded-rectangle'].includes(object.shape);
  return object.type === 'ellipse' && (object.shape == null || object.shape === 'ellipse');
}

export function hasWorkshopMixedTypes(objects) {
  return objects.some(({ type }) => type === 'rect' || type === 'ellipse')
    && objects.some(({ type }) => type === 'sticky' || type === 'text');
}

export function workshopShapeCopyInput(value) {
  const { requestId, draftScope, sourceId, observedRevision, objectId, previousId } = requireRecord(value);
  if (!Number.isSafeInteger(observedRevision) || observedRevision < 0 || objectId === sourceId
    || Object.keys(value).length !== (previousId === undefined ? 5 : 6) || previousId === requestId) {
    throw invalid('La commande de duplication est invalide.');
  }
  return { requestId: identifier(requestId), draftScope: identifier(draftScope), sourceId: identifier(sourceId),
    observedRevision, objectId: identifier(objectId), ...(previousId === undefined ? {} : { previousId: identifier(previousId) }) };
}

export function workshopShapeBatchInput(value) {
  const { draftScope, observedRevision, workshopVersion, items, previousId, mixed, preparePaste, paste } = requireRecord(value);
  if (!Number.isSafeInteger(observedRevision) || observedRevision < 0
    || (Object.hasOwn(value, 'mixed') && mixed !== true)) throw invalid('La commande de duplication est invalide.');
  const source = { draftScope: identifier(draftScope), observedRevision, ...(mixed && { mixed: true }) };
  if (Object.hasOwn(value, 'preparePaste')) {
    if (!Array.isArray(preparePaste) || !preparePaste.length || preparePaste.length > workshopShapeBatchLimit
      || new Set(preparePaste).size !== preparePaste.length || Object.keys(value).length !== 3 + Number(mixed === true)) {
      throw invalid('La sélection à copier est invalide.');
    }
    return { ...source, preparePaste: preparePaste.map(identifier) };
  }
  const placing = Object.hasOwn(value, 'paste');
  if (placing && previousId === undefined) {
    const { x, y, proof } = requireRecord(paste);
    if (Object.keys(paste).length !== 3 || typeof proof !== 'string' || !/^[a-f0-9]{64}$/u.test(proof)) throw invalid('Collage invalide.');
    coordinate(x);
    coordinate(y);
  } else if (placing && paste !== true) throw invalid('Rétablissement du collage invalide.');
  if (!Number.isSafeInteger(workshopVersion) || workshopVersion < 0
    || !Array.isArray(items) || items.length < (placing ? 1 : 2) || items.length > workshopShapeBatchLimit
    || Object.keys(value).length !== 4 + Number(previousId !== undefined) + Number(mixed === true) + Number(placing)) {
    throw invalid('La commande de duplication est invalide.');
  }
  const normalized = items.map(item => {
    const { requestId, sourceId, objectId } = requireRecord(item);
    if (Object.keys(item).length !== 3) throw invalid('La commande de duplication est invalide.');
    return { requestId: identifier(requestId), sourceId: identifier(sourceId), objectId: identifier(objectId) };
  });
  if (new Set(normalized.flatMap(({ requestId, sourceId, objectId }) => [requestId, sourceId, objectId])).size !== 3 * items.length
    || normalized.some(({ requestId }) => requestId === previousId)) throw invalid('La commande de duplication est invalide.');
  return { ...source, workshopVersion, items: normalized, ...(placing && { paste }),
    ...(previousId === undefined ? {} : { previousId: identifier(previousId) }) };
}

export function workshopToolRestriction() {
  return new RequestError(403, 'workshop_tool_restricted', 'L’animateur a retiré cet outil pendant l’atelier.');
}

export function createWorkshopTools(db, { transaction, requireBoard, requireWriteBoard }) {
  const before = db.prepare('SELECT version, active, images, drawing, shapes FROM board_workshop_tools WHERE board_id = ?');
  const settingsForMember = db.prepare(`SELECT t.images, t.drawing, t.shapes FROM board_workshop_tools t JOIN boards b ON t.board_id = b.id
    WHERE t.board_id = ? AND t.active = 1 AND b.owner_id <> ?`);
  const isLiveImage = db.prepare(`SELECT 1 FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0
    AND json_extract(payload, '$.type') = 'image'`);
  const save = db.prepare(`INSERT INTO board_workshop_tools (board_id, version, active, images, drawing, shapes) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (board_id) DO UPDATE SET version = excluded.version, active = excluded.active, images = excluded.images,
      drawing = excluded.drawing, shapes = excluded.shapes`);

  const shapeCopyReceipt = db.prepare(`SELECT draft_scope AS draftScope, digest, source_id AS sourceId, source_generation AS sourceGeneration,
    object_id AS objectId, revision, format_digest AS formatDigest
    FROM board_workshop_shape_copies WHERE board_id = ? AND user_id = ? AND request_id = ?`);
  const recordShapeCopy = db.prepare(`INSERT INTO board_workshop_shape_copies
    (board_id, user_id, request_id, draft_scope, digest, source_id, source_generation, object_id, revision, format_digest, previous_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (board_id, user_id, previous_id) DO NOTHING`);
  const shapeBatchReceipt = db.prepare(`SELECT draft_scope AS draftScope, digest, first_revision AS firstRevision, object_count AS size
    FROM board_workshop_shape_batches WHERE board_id = ? AND user_id = ? AND request_id = ?`);
  const recordShapeBatch = db.prepare(`INSERT INTO board_workshop_shape_batches
    (board_id, user_id, request_id, draft_scope, digest, first_revision, object_count, previous_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (board_id, user_id, previous_id) DO NOTHING`);

  function read(boardId) {
    const row = before.get(boardId);
    return row ? { version: row.version, active: Boolean(row.active), images: Boolean(row.images), drawing: Boolean(row.drawing), shapes: Boolean(row.shapes) }
      : { version: 0, active: false, images: true, drawing: true, shapes: true };
  }

  return {
    read,
    get(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        return read(boardId);
      }, 'DEFERRED');
    },
    update(boardId, userId, { expectedVersion, draftScope, active, images, drawing, shapes }, principal) {
      return transaction(() => {
        const board = requireWriteBoard(boardId, userId, draftScope, principal);
        if (board.role !== 'owner') throw new RequestError(403, 'forbidden', 'Seul le propriétaire peut régler les outils de l’atelier.');
        const state = read(boardId);
        if (expectedVersion !== state.version) throw new RequestError(409, 'workshop_tools_changed', 'Les outils de l’atelier ont changé. Relisez le réglage avant d’enregistrer.');
        const nextShapes = shapes ?? state.shapes;
        if (active === state.active && images === state.images && drawing === state.drawing && nextShapes === state.shapes) return { state, changed: false };
        const version = state.version + 1;
        save.run(boardId, version, Number(active), Number(images), Number(drawing), Number(nextShapes));
        return { state: { version, active, images, drawing, shapes: nextShapes }, changed: true };
      });
    },
    shapeCopyReceipt: (boardId, actor, requestId) => shapeCopyReceipt.get(boardId, actor, requestId),
    shapeBatchReceipt: (boardId, actor, requestId) => shapeBatchReceipt.get(boardId, actor, requestId),
    recordShapeBatch(boardId, actor, requestId, draftScope, digest, firstRevision, size, previousId) {
      return recordShapeBatch.run(boardId, actor, requestId, draftScope, digest, firstRevision, size, previousId ?? null).changes === 1;
    },
    recordShapeCopy(boardId, actor, { requestId, draftScope, sourceId, objectId, previousId }, digest, revision, sourceGeneration, formatDigest) {
      return recordShapeCopy.run(boardId, actor, requestId, draftScope, digest, sourceId, sourceGeneration, objectId, revision,
        formatDigest, previousId ?? null).changes === 1;
    },
    requireOperation(boardId, userId, operation, authorizedShapeCopy = false) {
      const creation = operation.kind === 'create' ? operation.object.type : undefined;
      const shape = !authorizedShapeCopy && isWorkshopShapeTool(creation);
      const possibleImageReplacement = operation.kind === 'update' && Object.hasOwn(operation.patch, 'url');
      if (creation !== 'pen' && creation !== 'image' && !shape && !possibleImageReplacement) return;
      const policy = settingsForMember.get(boardId, userId);
      if (policy && ((!policy.shapes && shape) || (!policy.drawing && creation === 'pen') || (!policy.images && (creation === 'image'
        || possibleImageReplacement && isLiveImage.get(boardId, operation.objectId))))) throw workshopToolRestriction();
    },
  };
}
