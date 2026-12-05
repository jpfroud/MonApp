import { identifier, invalid, requireRecord, RequestError } from './validation.mjs';

const shapeTools = ['rect', 'ellipse', 'line', 'arrow', 'connector'];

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
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS board_workshop_shape_tools_guard
    BEFORE INSERT ON board_operations
    WHEN json_extract(NEW.payload, '$.kind') = 'create'
      AND json_extract(NEW.payload, '$.object.type') IN (${shapeTools.map(type => `'${type}'`).join(', ')})
      AND EXISTS (SELECT 1 FROM board_workshop_tools t JOIN boards b ON b.id = t.board_id
        WHERE t.board_id = NEW.board_id AND t.active = 1 AND t.shapes = 0 AND NEW.user_id <> b.owner_id)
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
    requireOperation(boardId, userId, operation) {
      const creation = operation.kind === 'create' ? operation.object.type : undefined;
      const shape = isWorkshopShapeTool(creation);
      const possibleImageReplacement = operation.kind === 'update' && Object.hasOwn(operation.patch, 'url');
      if (creation !== 'pen' && creation !== 'image' && !shape && !possibleImageReplacement) return;
      const policy = settingsForMember.get(boardId, userId);
      if (policy && ((!policy.shapes && shape) || (!policy.drawing && creation === 'pen') || (!policy.images && (creation === 'image'
        || possibleImageReplacement && isLiveImage.get(boardId, operation.objectId))))) throw workshopToolRestriction();
    },
  };
}
