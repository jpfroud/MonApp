import { createMutationRate } from './mutation-rate.mjs';
import { copySourceId, creationTool, creationTools, isHiddenToolList, orderedTools, repeatsObject } from './participant-tools.mjs';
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
    && (!Object.hasOwn(value, 'shapes') || typeof value.shapes === 'boolean')
    && (!Object.hasOwn(value, 'hidden') || isHiddenToolList(value.hidden)));
}

/** Une page ancienne contrôle la forme exacte du réglage : la liste par outil ne part qu’à celles qui la demandent. */
export function workshopToolsProjection({ shapes, hidden, ...legacy }, includeShapes, includeHidden = false) {
  return { ...legacy, ...(includeShapes && { shapes }), ...(includeHidden && { hidden }) };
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

export function hiddenToolsInput(value) {
  const { expectedVersion, draftScope, active, hidden } = requireRecord(value);
  if (Object.keys(value).length !== 4 || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || typeof active !== 'boolean'
    || !isHiddenToolList(hidden)) throw invalid('Les outils de l’atelier sont invalides.');
  return { expectedVersion, draftScope: identifier(draftScope), active, hidden: orderedTools(hidden) };
}

/**
 * Cases que connaissent les versions précédentes. Chacune masque tout son groupe : dès qu’un de ses outils est masqué,
 * elle l’est aussi. Une version précédente se montre donc plus stricte, jamais plus permissive, sur ces outils.
 */
const legacyTools = { shapes: ['shapes', 'mindMaps'], images: ['icons', 'images'], drawing: ['drawing'] };
const legacyKeys = new Map(Object.entries(legacyTools).flatMap(([key, tools]) => tools.map(tool => [tool, key])));

function legacySelection(hidden) {
  return Object.fromEntries(Object.entries(legacyTools).map(([key, tools]) => [key, !tools.some(tool => hidden.includes(tool))]));
}

export function hiddenByBoxes(selection) {
  return orderedTools(Object.entries(legacyTools).flatMap(([key, tools]) => selection[key] === false ? tools : []));
}

/** Une page ancienne ne change que ses trois cases ; les outils qu’elle ne montre pas gardent leur réglage. */
function hiddenAfterLegacyChange(state, selection) {
  let { hidden } = state;
  for (const [key, tools] of Object.entries(legacyTools)) {
    if (selection[key] === undefined || selection[key] === state[key]) continue;
    hidden = [...hidden.filter(tool => !tools.includes(tool)), ...(selection[key] ? [] : tools)];
  }
  return orderedTools(hidden);
}

function isLocalCopySource(object) {
  return Boolean(object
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

/** `isIcon` relit le dessin d’une icône : un fichier qui n’en a que l’en-tête reste une image. */
export function createWorkshopTools(db, { transaction, requireBoard, requireWriteBoard, facilitation, isIcon, now }) {
  const toolOf = object => creationTool(object, isIcon);
  const toolsOf = object => creationTools(object, toolOf(object));
  // Chaque réglage part à toutes les pages ouvertes.
  const rateLimit = createMutationRate({ db, limit: 60, window: 10_000, maxUsers: 10_000,
    message: 'Trop de réglages d’outils à la suite. Réessayez dans un instant.' });
  const before = db.prepare('SELECT version, active, images, drawing, shapes FROM board_workshop_tools WHERE board_id = ?');
  const limitedMember = db.prepare(`SELECT 1 FROM board_workshop_tools t JOIN boards b ON t.board_id = b.id
    WHERE t.board_id = ? AND t.active = 1 AND b.owner_id <> ?`);
  const storedObject = db.prepare('SELECT payload, created_revision AS createdRevision, deleted FROM board_objects WHERE board_id = ? AND id = ?');
  const deletedPayload = db.prepare('SELECT payload FROM board_object_preimages WHERE board_id = ? AND object_id = ? AND expires_at > ?');
  const creationPayload = db.prepare(`SELECT json_extract(payload, '$.object') AS payload FROM board_operations
    WHERE board_id = ? AND revision = ? AND json_extract(payload, '$.object.id') = ?`);
  const setActive = db.prepare('UPDATE board_workshop_tools SET active = ? WHERE board_id = ?');
  const liveType = db.prepare(`SELECT json_extract(payload, '$.type') AS type FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0`);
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
    const state = row ? { version: row.version, active: Boolean(row.active), images: Boolean(row.images), drawing: Boolean(row.drawing), shapes: Boolean(row.shapes) }
      : { version: 0, active: false, images: true, drawing: true, shapes: true };
    return { ...state, hidden: facilitation.hiddenTools(boardId, state.version) ?? hiddenByBoxes(state) };
  }

  function hiddenFromParticipants(boardId) {
    const { active, hidden } = read(boardId);
    return active ? hidden : [];
  }

  /** Vrai si cette personne ne peut pas se servir de cet outil. */
  function isHidden(boardId, userId, tool) {
    return Boolean(limitedMember.get(boardId, userId)) && read(boardId).hidden.includes(tool) && !facilitation.isDesignated(boardId, userId);
  }

  /** Objet présent, ou supprimé depuis moins de trente minutes. Avec `original`, sa création dit ensuite encore avec quel outil il a été posé. */
  function readObject(boardId, id, original = false) {
    const row = storedObject.get(boardId, id);
    if (!row) return undefined;
    const payload = row.deleted ? (deletedPayload.get(boardId, id, now())
      ?? (original ? creationPayload.get(boardId, row.createdRevision, id) : undefined))?.payload : row.payload;
    return payload ? JSON.parse(payload) : undefined;
  }

  /**
   * Remettre un objet supprimé, même longtemps après, ou doubler celui que nomme la commande, s’il est présent ou vient
   * d’être coupé. Une seule lecture, quelle que soit la taille du tableau.
   */
  function repeatsBoardObject(boardId, { id, object }) {
    const source = readObject(boardId, object.id, true) ?? readObject(boardId, copySourceId(id) ?? '');
    return Boolean(source) && repeatsObject(object, source);
  }

  /** Ce que l’opération fait naître : une création, un changement de type, un croquis dans un post-it, un nouveau tracé ou une nouvelle image. */
  function createdObject(boardId, { kind, objectId, object, patch }) {
    if (kind === 'create') return object;
    if (kind !== 'update') return undefined;
    if (Object.hasOwn(patch, 'type')) return patch;
    if (patch.stickySketch?.length) return { type: 'pen' };
    if (!Object.hasOwn(patch, 'points') && !Object.hasOwn(patch, 'url')) return undefined;
    const { type } = liveType.get(boardId, objectId) ?? {};
    if (type === 'pen' && Object.hasOwn(patch, 'points')) return { type };
    return type === 'image' && Object.hasOwn(patch, 'url') ? { type, url: patch.url } : undefined;
  }

  return {
    read,
    get(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        return read(boardId);
      }, 'DEFERRED');
    },
    /** `hidden` vient de l’interface actuelle, les trois cases d’une page plus ancienne. */
    update(boardId, userId, { expectedVersion, draftScope, active, hidden: requested, ...selection }, principal) {
      return transaction(() => {
        const board = requireWriteBoard(boardId, userId, draftScope, principal);
        rateLimit(userId);
        if (!facilitation.canFacilitate(board, userId)) {
          throw new RequestError(403, 'forbidden', 'Seules les personnes qui animent le tableau règlent les outils des participants.');
        }
        const state = read(boardId);
        if (expectedVersion !== state.version) throw new RequestError(409, 'workshop_tools_changed', 'Les outils de l’atelier ont changé. Relisez le réglage avant d’enregistrer.');
        const hidden = requested ?? hiddenAfterLegacyChange(state, selection);
        if (active === state.active && hidden.join() === state.hidden.join()) return { state, changed: false };
        const version = state.version + 1;
        const { images, drawing, shapes } = legacySelection(hidden);
        save.run(boardId, version, Number(active), Number(images), Number(drawing), Number(shapes));
        const expressible = hidden.join() === hiddenByBoxes({ images, drawing, shapes }).join();
        facilitation.saveHiddenTools(boardId, expressible ? undefined : { version, hidden });
        return { state: { version, active, images, drawing, shapes, hidden }, changed: true };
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
    isHidden,
    /** Vrai si l’atelier limite les outils de cette personne : chacune de ses créations se vérifie alors à part. */
    limits: (boardId, userId) => Boolean(limitedMember.get(boardId, userId)),
    toolsOf,
    requireTool(boardId, userId, tool) {
      if (isHidden(boardId, userId, tool)) throw workshopToolRestriction();
    },
    hiddenFromParticipants,
    /** Un visiteur suit les limites des participants ; rien ne l’en dispense. */
    requireVisitorCreation(boardId, object) {
      const hidden = hiddenFromParticipants(boardId);
      if (hidden.length && toolsOf(object).some(tool => hidden.includes(tool))) throw workshopToolRestriction();
    },
    /**
     * Refuse la création faite avec un outil masqué, sauf pour une personne qui anime, une note privée révélée, un objet
     * supprimé que l’on remet ou un objet que l’on double. `verifiedRepeat` : le serveur vient de le vérifier lui-même.
     * `usedTools` nomme les outils quand l’objet ne les dit pas : les pages d’un fichier viennent d’« Importer », une copie
     * liée des outils de son original. Rend vrai si le déclencheur de la base doit être levé : il ne connaît que le propriétaire
     * et les trois cases d’origine.
     */
    requireOperation(boardId, userId, operation, { verifiedRepeat = false, revealed = false, usedTools } = {}) {
      const created = createdObject(boardId, operation);
      // Relire le dessin d’une icône a un coût : seulement pour une personne que les outils limitent.
      const tool = created && limitedMember.get(boardId, userId) && toolOf(created);
      if (!tool) return false;
      const state = read(boardId);
      const tools = usedTools ?? creationTools(created, tool);
      if (tools.some(id => state.hidden.includes(id)) && !verifiedRepeat && !revealed && !facilitation.isDesignated(boardId, userId)
        && !(operation.kind === 'create' && repeatsBoardObject(boardId, operation))) throw workshopToolRestriction();
      return state[legacyKeys.get(tool)] === false;
    },
    /** Lève la limite le temps d’écrire une opération, dans la transaction en cours : personne d’autre ne le voit. */
    withoutGuard(boardId, write) {
      setActive.run(0, boardId);
      try { return write(); }
      finally { setActive.run(1, boardId); }
    },
  };
}
