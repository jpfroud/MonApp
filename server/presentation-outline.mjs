import { createHash } from 'node:crypto';
import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';
import { createOutlineInstructions, outlineInstructionSchema } from './presentation-outline-instructions.mjs';
import { createOutlineTitles, outlineTitleInput, outlineTitleSchema } from './presentation-outline-titles.mjs';

const stepLimit = 10_000;
const storedOutlineLimit = 2 * 1024 * 1024;

export const presentationOutlineSchema = `
  CREATE TABLE IF NOT EXISTS board_presentation_outlines (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    steps TEXT NOT NULL CHECK (length(CAST(steps AS BLOB)) <= ${storedOutlineLimit}
      AND json_valid(steps) AND json_type(steps) = 'array' AND json_array_length(steps) <= ${stepLimit})
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_presentation_outline_paragraph_writes (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS board_outline_guard_legacy_update
  BEFORE UPDATE OF steps ON board_presentation_outlines
  WHEN NOT EXISTS (SELECT 1 FROM board_presentation_outline_paragraph_writes WHERE board_id = OLD.board_id)
    AND EXISTS (SELECT 1 FROM json_each(OLD.steps) WHERE json_extract(value, '$.kind') = 'text')
  BEGIN
    SELECT RAISE(ABORT, 'presentation_outline_paragraph_client_required');
  END;
  CREATE TRIGGER IF NOT EXISTS board_outline_guard_legacy_delete
  BEFORE DELETE ON board_presentation_outlines
  WHEN EXISTS (SELECT 1 FROM boards WHERE id = OLD.board_id)
    AND NOT EXISTS (SELECT 1 FROM board_presentation_outline_paragraph_writes WHERE board_id = OLD.board_id)
    AND EXISTS (SELECT 1 FROM json_each(OLD.steps) WHERE json_extract(value, '$.kind') = 'text')
  BEGIN
    SELECT RAISE(ABORT, 'presentation_outline_paragraph_client_required');
  END;
  CREATE TABLE IF NOT EXISTS board_presentation_outline_frame_fence (
    id INTEGER PRIMARY KEY CHECK (id = 0)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS board_presentation_outline_frame_writes (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    transaction_only INTEGER NOT NULL DEFAULT 1 CHECK (transaction_only = 1),
    FOREIGN KEY (transaction_only) REFERENCES board_presentation_outline_frame_fence(id) DEFERRABLE INITIALLY DEFERRED
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS board_outline_guard_frame_update
  BEFORE UPDATE ON board_presentation_outlines
  WHEN NOT EXISTS (SELECT 1 FROM board_presentation_outline_frame_writes WHERE board_id = OLD.board_id)
    AND EXISTS (SELECT 1 FROM json_each(OLD.steps) WHERE json_extract(value, '$.kind') = 'frame')
  BEGIN
    SELECT RAISE(ABORT, 'presentation_outline_frame_client_required');
  END;
  CREATE TRIGGER IF NOT EXISTS board_outline_guard_frame_delete
  BEFORE DELETE ON board_presentation_outlines
  WHEN EXISTS (SELECT 1 FROM boards WHERE id = OLD.board_id)
    AND NOT EXISTS (SELECT 1 FROM board_presentation_outline_frame_writes WHERE board_id = OLD.board_id)
    AND EXISTS (SELECT 1 FROM json_each(OLD.steps) WHERE json_extract(value, '$.kind') = 'frame')
  BEGIN
    SELECT RAISE(ABORT, 'presentation_outline_frame_client_required');
  END;
  CREATE TRIGGER IF NOT EXISTS board_outline_guard_frame_replace
  BEFORE INSERT ON board_presentation_outlines
  WHEN NOT EXISTS (SELECT 1 FROM board_presentation_outline_frame_writes WHERE board_id = NEW.board_id)
    AND EXISTS (SELECT 1 FROM board_presentation_outlines plan JOIN json_each(plan.steps) step
      WHERE plan.board_id = NEW.board_id AND json_extract(step.value, '$.kind') = 'frame')
  BEGIN
    SELECT RAISE(ABORT, 'presentation_outline_frame_client_required');
  END;
` + outlineInstructionSchema + outlineTitleSchema;

function supportsKind(kind, { paragraphs, frames }) {
  return kind === 'sticky' || (paragraphs && (kind === 'text' || (frames && kind === 'frame')));
}

export function presentationOutlineInput(value, options = {}) {
  const { expectedVersion, draftScope, observedRevision, objectId, action, anchorId, side, kind } = requireRecord(value);
  const typedAdd = options.paragraphs && action === 'add';
  const rename = options.showTitles && action === 'rename';
  if (Object.keys(value).length !== (rename ? 8 : action === 'move' ? 7 : typedAdd ? 6 : 5)
    || (typedAdd && !supportsKind(kind, options)) || typeof expectedVersion !== 'string' || !/^[0-9a-f]{64}$/u.test(expectedVersion)
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0 || (!rename && !['add', 'remove', 'move'].includes(action))) {
    throw invalid('Modification du plan de présentation invalide.');
  }
  const command = { expectedVersion, draftScope: identifier(draftScope), observedRevision, objectId: identifier(objectId), action };
  if (rename) return { ...command, ...outlineTitleInput(value) };
  if (typedAdd) return { ...command, kind };
  if (action !== 'move') return command;
  const anchor = identifier(anchorId);
  if (anchor === command.objectId || (side !== 'before' && side !== 'after')) throw invalid('Indiquez un repère distinct pour le déplacement.');
  return { ...command, anchorId: anchor, side };
}

function publicOutline(boardId, steps, options) {
  const visible = steps.filter(step => supportsKind(step.kind ?? 'sticky', options));
  const references = visible.map(({ id, generation, kind }) => kind ? [id, generation, kind] : [id, generation]);
  const version = createHash('sha256').update(JSON.stringify([boardId, references])).digest('hex');
  return { version, steps: visible, ...(options.paragraphs && { paragraphsSupported: true }),
    ...(supportsKind('frame', options) && { framesSupported: true }) };
}

const objectType = `json_extract(item.payload, '$.type')`;
const stepType = `COALESCE(json_extract(rank.value, '$.kind'), 'sticky')`;
const stepColumns = `item.id, item.created_revision AS generation, NULLIF(${objectType}, 'sticky') AS kind`;
const eligibleObject = `
  item.deleted = 0 AND (${objectType} = 'sticky' OR (${objectType} = 'text'
    AND json_type(item.payload, '$.mindMapParentId') IS NULL)
    OR (${objectType} = 'frame' AND json_type(item.payload, '$.gridArea') IS NULL
      AND json_extract(item.payload, '$.w') > 0 AND json_extract(item.payload, '$.h') > 0))
  AND json_extract(item.payload, '$.opacity') IS NOT 0
  AND json_extract(item.payload, '$.groupId') IS NULL
  AND json_extract(item.payload, '$.frameParentId') IS NULL
  AND json_extract(item.payload, '$.prototypeTargetId') IS NULL
  AND json_extract(item.payload, '$.prototypeBranch') IS NULL
  AND json_extract(item.payload, '$.prototypeControl') IS NULL
`;

const outlineObjectChanged = () => new RequestError(409, 'presentation_outline_object_changed',
  'Un repère a changé ou ne peut plus faire partie du plan.');
const outlineChanged = () => new RequestError(409, 'presentation_outline_changed',
  'Le plan de présentation a changé. Relisez-le avant de réessayer.');

export function createPresentationOutline(db, { transaction, requireBoard, requireWriteBoard, replicationRestricted, privateRoundActive, linkedCopy }) {
  const currentSteps = db.prepare(`
    -- Preserve the pinned type while its object is converted. Only a matching type can expose the step.
    SELECT item.id, item.created_revision AS generation, NULLIF(${stepType}, 'sticky') AS kind,
      (${stepType} = ${objectType} AND ${eligibleObject}) AS eligible
    FROM board_presentation_outlines outline
    JOIN json_each(outline.steps) rank
    -- Read each rank once, then look up its object by primary key instead of rescanning the order per object.
    CROSS JOIN board_objects item ON item.board_id = outline.board_id AND item.id = json_extract(rank.value, '$.id')
      AND item.created_revision = json_extract(rank.value, '$.generation')
    WHERE outline.board_id = ? AND item.deleted = 0
    ORDER BY rank.key
  `);
  const oneStep = db.prepare(`
    SELECT ${stepColumns} FROM board_objects item
    WHERE item.board_id = ? AND item.id = ? AND ${eligibleObject}
  `);
  const pinnedObject = db.prepare(`
    SELECT item.payload FROM board_presentation_outlines outline
    JOIN json_each(outline.steps) rank
    JOIN board_objects item ON item.board_id = outline.board_id AND item.id = json_extract(rank.value, '$.id')
      AND item.created_revision = json_extract(rank.value, '$.generation')
    WHERE outline.board_id = ? AND item.id = ? AND item.created_revision = ?
      AND ${eligibleObject} AND ${objectType} = ? AND ${stepType} = ${objectType}
  `);
  const write = db.prepare(`
    INSERT INTO board_presentation_outlines (board_id, steps) VALUES (?, ?)
    ON CONFLICT(board_id) DO UPDATE SET steps = excluded.steps
  `);
  const clear = db.prepare('DELETE FROM board_presentation_outlines WHERE board_id = ?');
  const grantWrite = db.prepare('INSERT INTO board_presentation_outline_paragraph_writes (board_id) VALUES (?)');
  const endWrite = db.prepare('DELETE FROM board_presentation_outline_paragraph_writes WHERE board_id = ?');
  const grantFrameWrite = db.prepare('INSERT INTO board_presentation_outline_frame_writes (board_id) VALUES (?)');
  const endFrameWrite = db.prepare('DELETE FROM board_presentation_outline_frame_writes WHERE board_id = ?');
  const instructions = createOutlineInstructions(db);
  const titles = createOutlineTitles(db);

  function requireAvailable(boardId, breakoutActive) {
    if (breakoutActive || privateRoundActive(boardId)) {
      throw new RequestError(409, 'presentation_outline_workshop', 'Le plan de présentation est indisponible pendant le tour privé ou en salle de sous-groupe.');
    }
  }

  const reference = ({ id, generation, kind }) => kind ? { id, generation, kind } : { id, generation };

  function liveSteps(boardId) {
    return currentSteps.all(boardId).filter(({ id, generation }) => !linkedCopy(boardId, id, generation));
  }

  function activeSteps(boardId) {
    return liveSteps(boardId).filter(step => step.eligible).map(reference);
  }

  function saveOutline(boardId, steps) {
    // Older binaries only hold the paragraph permit. A deferred FK prevents committing a frame permit.
    grantWrite.run(boardId);
    grantFrameWrite.run(boardId);
    try {
      if (steps.length) write.run(boardId, JSON.stringify(steps));
      else clear.run(boardId);
    } finally {
      endFrameWrite.run(boardId);
      endWrite.run(boardId);
    }
  }

  function writeBoard(boardId, userId, draftScope, principal, breakoutActive) {
    const board = requireWriteBoard(boardId, userId, draftScope, principal);
    requireAvailable(boardId, breakoutActive);
    if (replicationRestricted(board)) {
      throw new RequestError(403, 'presentation_outline_replication_restricted', 'La classification réserve la modification du plan au propriétaire.');
    }
    return board;
  }

  function requireStepCapacity(steps) {
    if (steps.length >= stepLimit) {
      throw new RequestError(409, 'presentation_outline_limit', 'Le plan de présentation accepte jusqu’à 10 000 repères.');
    }
  }

  function requireOutlinedStep(outline, { objectId, generation }) {
    if (!outline.steps.some(step => step.id === objectId && step.generation === generation)) throw outlineObjectChanged();
  }

  function projectedOutline(boardId, outline, { showInstructions, showTitles }) {
    const projected = showInstructions ? instructions.list(boardId, outline) : outline;
    return showTitles ? titles.list(boardId, projected) : projected;
  }

  return {
    // The cluster transaction must capture the full order before reparenting hides the selected steps.
    prepareParentArea(boardId, userId, input, principal, contextBlocked) {
      writeBoard(boardId, userId, input.draftScope, principal, contextBlocked);
      const live = liveSteps(boardId);
      requireStepCapacity(live);
      const roots = new Set(input.noteIds);
      return {
        version: createHash('sha256').update(JSON.stringify(live)).digest('hex'),
        nestedStepCount: live.filter(step => step.eligible && roots.has(step.id)).length,
        append(generation) {
          const frame = oneStep.get(boardId, input.requestId);
          if (frame?.kind !== 'frame' || frame.generation !== generation || linkedCopy(boardId, frame.id, generation)) {
            throw outlineObjectChanged();
          }
          saveOutline(boardId, [...live.map(reference), reference(frame)]);
        },
      };
    },
    pinnedObject(boardId, id, generation, kind) {
      if (kind !== 'sticky' && kind !== 'text' && kind !== 'frame') return null;
      const row = pinnedObject.get(boardId, id, generation, kind);
      return row && !linkedCopy(boardId, id, generation) ? JSON.parse(row.payload) : null;
    },
    read(boardId, userId, principal, breakoutActive, options = {}) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        requireAvailable(boardId, breakoutActive);
        return projectedOutline(boardId, publicOutline(boardId, activeSteps(boardId), options), options);
      }, 'DEFERRED');
    },
    readInstruction(boardId, userId, target, principal, breakoutActive, options = {}) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        requireAvailable(boardId, breakoutActive);
        const outline = publicOutline(boardId, activeSteps(boardId), options);
        requireOutlinedStep(outline, target);
        return { instruction: instructions.read(boardId, target.objectId, target.generation), outlineVersion: outline.version };
      }, 'DEFERRED');
    },
    setInstruction(boardId, userId, input, principal, breakoutActive, options = {}) {
      return transaction(() => {
        const board = writeBoard(boardId, userId, input.draftScope, principal, breakoutActive);
        const outline = publicOutline(boardId, activeSteps(boardId), options);
        if (outline.version !== input.expectedOutlineVersion) throw outlineChanged();
        requireOutlinedStep(outline, input);
        if (input.generation > input.observedRevision || input.observedRevision > board.revision) throw outlineObjectChanged();
        return { ...instructions.change(boardId, input), outlineVersion: outline.version };
      });
    },
    set(boardId, userId, input, principal, breakoutActive, options = {}) {
      const { expectedVersion, draftScope, observedRevision, objectId, action, anchorId, side, kind } = input;
      const { showTitles } = options;
      return transaction(() => {
        const board = writeBoard(boardId, userId, draftScope, principal, breakoutActive);
        const live = liveSteps(boardId);
        const active = live.filter(step => step.eligible).map(reference);
        const current = publicOutline(boardId, active, options);
        if (current.version !== expectedVersion) throw outlineChanged();
        const result = (changed, outline = current) => ({ outline: projectedOutline(boardId, outline, options), changed });
        const save = steps => {
          saveOutline(boardId, steps);
          return result(true, publicOutline(boardId, activeSteps(boardId), options));
        };
        const candidate = oneStep.get(boardId, objectId);
        if (!candidate || candidate.generation > observedRevision || observedRevision > board.revision
          || !supportsKind(candidate.kind ?? 'sticky', options) || (kind && kind !== (candidate.kind ?? 'sticky'))
          || linkedCopy(boardId, objectId, candidate.generation)) {
          throw outlineObjectChanged();
        }
        if (action === 'rename') {
          if (!showTitles) throw invalid('Format de titre indisponible.');
          requireOutlinedStep(current, input);
          return result(titles.change(boardId, input));
        }
        // Edit the full live order. Hidden, nested and unnegotiated steps keep their metadata.
        const steps = live.map(reference);
        if (action === 'move') {
          const visibleFrom = current.steps.findIndex(step => step.id === objectId);
          const visibleAnchor = current.steps.findIndex(step => step.id === anchorId && step.generation <= observedRevision);
          if (visibleFrom < 0 || visibleAnchor < 0) throw outlineObjectChanged();
          if (visibleFrom === visibleAnchor + (side === 'after' ? 1 : -1)) return result(false);
          const from = steps.findIndex(step => step.id === objectId);
          const [step] = steps.splice(from, 1);
          const anchor = steps.findIndex(item => item.id === anchorId && item.kind === current.steps[visibleAnchor].kind);
          steps.splice(anchor + Number(side === 'after'), 0, step);
          return save(steps);
        }
        const included = current.steps.some(step => step.id === objectId);
        if (included === (action === 'add')) return result(false);
        if (action === 'remove') return save(steps.filter(step => step.id !== objectId));
        // An explicit pin after conversion replaces the old type, even in a full outline.
        const replaced = steps.findIndex(step => step.id === objectId && step.generation === candidate.generation);
        if (replaced >= 0) {
          steps.splice(replaced, 1);
          instructions.discard(boardId, objectId, candidate.generation);
          titles.discard(boardId, objectId, candidate.generation);
        }
        requireStepCapacity(steps);
        return save([...steps, reference(candidate)]);
      });
    },
  };
}
