import { createHash } from 'node:crypto';
import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';
import { createOutlineInstructions, outlineInstructionSchema, readInstructionMarks, storedInstructionMarks } from './presentation-outline-instructions.mjs';
import { createOutlineTitles, outlineTitleInput, outlineTitleSchema } from './presentation-outline-titles.mjs';
import { createOutlineCovers } from './outline-covers.mjs';
import { createOutlineSketches } from './outline-sketches.mjs';
import { awaitedCutSql } from './whole-return.mjs';
import { outlineObjectKinds } from './outline-step-kinds.mjs';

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

function supportsKind(kind, { paragraphs, frames, objects }) {
  return kind === 'sticky' || (paragraphs && (kind === 'text' || (frames && (kind === 'frame' || (objects && outlineObjectKinds.has(kind))))));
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
  if (anchor === command.objectId || (side !== 'before' && side !== 'after')) throw invalid('Indiquez une étape distincte pour le déplacement.');
  return { ...command, anchorId: anchor, side };
}

const reference = ({ id, generation, kind }) => kind ? { id, generation, kind } : { id, generation };
// Chaque écriture du plan garde le masquage et la mise en forme des consignes, même demandée par un client qui les ignore.
const storedStep = ({ hidden, marks, ...step }) => ({ ...reference(step), ...(hidden && { hidden: true }), ...(marks && { marks }) });

function publicOutline(boardId, live, options) {
  const nesting = options.nesting && supportsKind('frame', options);
  // Une page qui connaît tous les types garde l’étape d’un objet converti. Les autres ne voient que le type épinglé.
  const steps = options.objects ? live.map(step => ({ ...step, kind: step.currentKind, eligible: step.placeable })) : live;
  const eligible = steps.filter(step => step.eligible && supportsKind(step.kind ?? 'sticky', options)
    && (step.kind !== 'frame' || step.parentId === null || nesting));
  // Un post-it ou un texte garde sa place dans le plan quand une zone le prend. Seules les zones se rangent sous la leur.
  const children = Map.groupBy(eligible, step => step.kind === 'frame' ? step.parentId : null);
  const visible = [];
  // Only walk from eligible roots. Orphans and cycles have no path into this projection.
  function visit(parentId, depth) {
    for (const step of children.get(parentId) ?? []) {
      visible.push(parentId === null ? reference(step) : { ...reference(step), parentId });
      if (nesting && step.kind === 'frame' && depth < 2) visit(step.id, depth + 1);
    }
  }
  visit(null, 0);
  const references = visible.map(({ id, generation, kind, parentId }) =>
    parentId ? [id, generation, kind, parentId] : kind ? [id, generation, kind] : [id, generation]);
  const version = createHash('sha256').update(JSON.stringify([boardId, references])).digest('hex');
  return { version, steps: visible, ...(options.paragraphs && { paragraphsSupported: true }),
    ...(supportsKind('frame', options) && { framesSupported: true }), ...(nesting && { nestingSupported: true }),
    ...(supportsKind('image', options) && { objectsSupported: true }) };
}

const objectType = `json_extract(item.payload, '$.type')`;
const stepType = `COALESCE(json_extract(rank.value, '$.kind'), 'sticky')`;
const stepColumns = `item.id, item.created_revision AS generation, NULLIF(${objectType}, 'sticky') AS kind`;
const sketchGroup = `CASE WHEN ${objectType} = 'pen' THEN json_extract(item.payload, '$.groupId') END AS sketch`;
// Le groupe d’un trait se vérifie ensuite, en une lecture pour tout le plan : `outline-sketches.mjs`.
const eligiblePin = `
  item.deleted = 0 AND (${objectType} = 'sticky' OR (json_type(item.payload, '$.mindMapParentId') IS NULL AND (${objectType} = 'text'
    OR (${objectType} IN ('frame', ${[...outlineObjectKinds].map(kind => `'${kind}'`).join(', ')}) AND json_type(item.payload, '$.gridArea') IS NULL
      AND (json_extract(item.payload, '$.w') > 0 AND json_extract(item.payload, '$.h') > 0
        -- Un trait droit n’a pas de hauteur : dans un croquis, c’est le dessin entier qui se montre.
        OR ${objectType} = 'pen' AND json_extract(item.payload, '$.groupId') IS NOT NULL)))))
  AND json_extract(item.payload, '$.opacity') IS NOT 0
  AND (json_extract(item.payload, '$.groupId') IS NULL OR ${objectType} = 'pen')
  AND json_extract(item.payload, '$.prototypeTargetId') IS NULL
  AND json_extract(item.payload, '$.prototypeBranch') IS NULL
  AND json_extract(item.payload, '$.prototypeControl') IS NULL
  AND (json_extract(item.payload, '$.frameParentId') IS NULL OR ${objectType} = 'frame' OR NOT EXISTS (SELECT 1 FROM board_objects zone
    WHERE zone.board_id = item.board_id AND zone.id = json_extract(item.payload, '$.frameParentId')
      AND json_type(zone.payload, '$.gridArea') IS NOT NULL))
`;
const eligibleRoot = `${eligiblePin} AND (${objectType} <> 'frame' OR json_extract(item.payload, '$.frameParentId') IS NULL)`;

// Tout ce qu’une page à jour sait présenter.
const everyStep = { paragraphs: true, frames: true, nesting: true, objects: true };

const outlineObjectChanged = () => new RequestError(409, 'presentation_outline_object_changed',
  'Une étape a changé ou ne peut plus faire partie du plan.');
const outlineChanged = () => new RequestError(409, 'presentation_outline_changed',
  'Le plan de présentation a changé. Relisez-le avant de réessayer.');

/** Une zone rangée dans une autre s’ajoute sous elle : la zone qui la tient est au plan, deux niveaux plus haut au plus. */
function holdsNested(outline, parentId, options) {
  if (!options.nesting) return false;
  const parent = outline.steps.find(step => step.id === parentId && step.kind === 'frame');
  return Boolean(parent) && !outline.steps.find(step => step.id === parent.parentId)?.parentId;
}

export function createPresentationOutline(db, { transaction, requireBoard, requireWriteBoard, canFacilitate, mayReveal, replicationRestricted, privateRoundActive, linkedCopy, hasLinkedCopies, recordEvent, readableElsewhere, coverChanged, announceRestored, now = Date.now }) {
  const currentSteps = db.prepare(`
    -- Preserve the pinned type while its object is converted. Only a matching type can expose the step.
    SELECT /* board ?0 */ item.id, item.created_revision AS generation, NULLIF(${stepType}, 'sticky') AS kind,
      json_extract(item.payload, '$.frameParentId') AS parentId, json_extract(rank.value, '$.hidden') AS hidden,
      json_extract(rank.value, '$.marks') AS marks, NULLIF(${objectType}, 'sticky') AS currentKind, ${sketchGroup}, (${eligiblePin}) AS placeable, (${stepType} = ${objectType} AND ${eligiblePin}) AS eligible
    FROM board_presentation_outlines outline
    JOIN json_each(outline.steps) rank
    -- Read each rank once, then look up its object by primary key instead of rescanning the order per object.
    CROSS JOIN board_objects item ON item.board_id = outline.board_id AND item.id = json_extract(rank.value, '$.id')
      AND item.created_revision = json_extract(rank.value, '$.generation')
    WHERE outline.board_id = ? AND item.deleted = 0
    ORDER BY rank.key
  `);
  const oneStep = db.prepare(`
    SELECT /* board ?0 */ ${stepColumns}, json_extract(item.payload, '$.frameParentId') AS parentId, ${sketchGroup} FROM board_objects item
    WHERE item.board_id = ? AND item.id = ? AND ${eligiblePin}
  `);
  const sketches = createOutlineSketches(db);
  // Supprimés, ces objets peuvent encore revenir : leur copie de secours est gardée.
  const returningSteps = db.prepare(`SELECT /* board ?0 */ item.id, item.created_revision AS generation
    FROM board_presentation_outlines outline
    JOIN json_each(outline.steps) rank
    CROSS JOIN board_objects item ON item.board_id = outline.board_id AND item.id = json_extract(rank.value, '$.id')
      AND item.created_revision = json_extract(rank.value, '$.generation') AND item.deleted = 1
    WHERE outline.board_id = ? AND (EXISTS (SELECT 1 FROM board_object_preimages kept WHERE kept.board_id = item.board_id AND kept.object_id = item.id AND kept.expires_at > ?)
      OR ${awaitedCutSql('item', '?')})`);
  const pinnedObject = db.prepare(`
    SELECT /* board ?0 */ item.payload FROM board_presentation_outlines outline
    JOIN json_each(outline.steps) rank
    JOIN board_objects item ON item.board_id = outline.board_id AND item.id = json_extract(rank.value, '$.id')
      AND item.created_revision = json_extract(rank.value, '$.generation')
    WHERE outline.board_id = ? AND item.id = ? AND item.created_revision = ?
      AND ${eligibleRoot} AND ${objectType} = ? AND ${stepType} = ${objectType}
  `);
  const write = db.prepare(`
    INSERT INTO board_presentation_outlines (board_id, steps) VALUES (?, ?)
    ON CONFLICT(board_id) DO UPDATE SET steps = excluded.steps
  `);
  const storedSteps = db.prepare('SELECT steps FROM board_presentation_outlines WHERE board_id = ?');
  const storedMarks = db.prepare(`SELECT json_extract(rank.value, '$.marks') AS marks FROM board_presentation_outlines outline JOIN json_each(outline.steps) rank
    WHERE outline.board_id = ? AND json_extract(rank.value, '$.id') = ? AND json_extract(rank.value, '$.generation') = ?`);
  const marksOf = (boardId, { objectId, generation }) => storedMarks.get(boardId, objectId, generation)?.marks ?? null;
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

  /** Une copie liée ne porte pas d’étape. Presque aucun tableau n’en a : une seule lecture le dit, au lieu d’une par étape. */
  const withoutLinkedCopies = (boardId, steps) => hasLinkedCopies(boardId)
    ? steps.filter(({ id, generation }) => !linkedCopy(boardId, id, generation)) : steps;

  const copiedSteps = db.prepare(`SELECT ${stepColumns} FROM board_objects item WHERE item.board_id = ? AND item.deleted = 0
    AND item.id IN (SELECT value FROM json_each(?))`);

  function liveSteps(boardId) {
    return sketches.settle(boardId, withoutLinkedCopies(boardId, currentSteps.all(boardId)));
  }

  const covers = createOutlineCovers(db, { transaction, writeBoard, liveSteps, withoutLinkedCopies, saveOutline, mayReveal, recordEvent, readableElsewhere, coverChanged, announceRestored });

  function currentOutline(boardId, options) {
    return publicOutline(boardId, liveSteps(boardId), options);
  }

  /** Étapes dont l’objet est supprimé et que le plan garde sans les montrer : masquées, ou encore récupérables. */
  const absentSteps = boardId => new Map([...covers.deleted(boardId), ...returningSteps.all(boardId, now(), now())].map(step => [step.id, step.generation]));

  function saveOutline(boardId, steps) {
    const absent = absentSteps(boardId);
    for (const { id } of steps) absent.delete(id);
    const order = [...steps];
    if (absent.size) {
      // Chacune reste derrière l’étape qu’elle suivait, où que celle-ci soit allée.
      const present = new Set(steps.map(({ id }) => id));
      const after = new Map();
      let before = null;
      for (const step of JSON.parse(storedSteps.get(boardId)?.steps ?? '[]')) {
        if (present.has(step.id)) before = step.id;
        else if (absent.get(step.id) === step.generation) after.set(before, [...after.get(before) ?? [], step]);
      }
      order.splice(0, order.length, ...after.get(null) ?? [], ...steps.flatMap(step => [step, ...after.get(step.id) ?? []]));
    }
    writeSteps(boardId, order.slice(0, stepLimit).map(storedStep));
  }

  function writeSteps(boardId, stored) {
    // Older binaries only hold the paragraph permit. A deferred FK prevents committing a frame permit.
    grantWrite.run(boardId);
    grantFrameWrite.run(boardId);
    try {
      if (stored.length) write.run(boardId, JSON.stringify(stored));
      else clear.run(boardId);
    } finally {
      endFrameWrite.run(boardId);
      endWrite.run(boardId);
    }
  }

  function writeBoard(boardId, userId, draftScope, principal, breakoutActive) {
    const board = requireWriteBoard(boardId, userId, draftScope, principal);
    if (!canFacilitate(board, userId)) {
      throw new RequestError(403, 'presentation_outline_facilitator_required', 'Seules les personnes qui animent le tableau modifient le plan de présentation.');
    }
    requireAvailable(boardId, breakoutActive);
    if (replicationRestricted(board)) {
      throw new RequestError(403, 'presentation_outline_replication_restricted', 'La classification réserve la modification du plan au propriétaire.');
    }
    return board;
  }

  function requireStepCapacity(boardId, steps) {
    // Supprimée, une étape garde sa place tant qu’elle peut revenir.
    if (steps.length + absentSteps(boardId).size >= stepLimit) {
      throw new RequestError(409, 'presentation_outline_limit', 'Le plan de présentation accepte jusqu’à 10 000 étapes.');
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
      requireStepCapacity(boardId, live);
      const roots = new Set(input.noteIds);
      return {
        // Masquer ou révéler ne change ni l’ordre ni la place de la zone à créer.
        version: createHash('sha256').update(JSON.stringify(live.map(({ hidden: _, marks: _marks, ...step }) => step))).digest('hex'),
        nestedStepCount: live.filter(step => step.eligible && step.kind === 'frame' && step.parentId === null && roots.has(step.id)).length,
        append(generation) {
          const frame = oneStep.get(boardId, input.requestId);
          if (frame?.kind !== 'frame' || frame.parentId !== null || frame.generation !== generation || linkedCopy(boardId, frame.id, generation)) {
            throw outlineObjectChanged();
          }
          saveOutline(boardId, [...live, frame]);
        },
      };
    },
    /** Le trait qui tient l’étape d’un croquis disparaît : un autre la reprend, avec son titre et sa consigne, et son identifiant est rendu. Une étape masquée garde les règles des rideaux. */
    handOver(boardId, stroke, generation) {
      const stored = storedSteps.get(boardId)?.steps;
      if (!stored?.includes(stroke.id)) return;
      const steps = JSON.parse(stored);
      const held = steps.find(step => step.id === stroke.id && step.generation === generation);
      if (!held || held.hidden) return;
      const others = sketches.others(boardId, stroke);
      if (others.some(other => steps.some(step => step.id === other.id && step.generation === other.generation))) return;
      const heir = others.find(other => !linkedCopy(boardId, other.id, other.generation));
      if (!heir) return;
      const kept = [titles, instructions].map(metadata => [metadata, metadata.saved(boardId, stroke.id, generation)]);
      saveOutline(boardId, steps.map(step => step === held ? { ...held, ...heir } : step));
      for (const [metadata, row] of kept) if (row) metadata.keep(boardId, heir, row);
      return heir.id;
    },
    /** Titre et consigne d’une étape, objet présent ou supprimé : seulement pour les garder d’une suppression à son retour. */
    saved: (boardId, id, generation) => [titles, instructions].map(metadata => metadata.saved(boardId, id, generation)),
    keep(boardId, step, saved = []) {
      for (const [index, metadata] of [titles, instructions].entries()) if (saved[index]) metadata.keep(boardId, step, saved[index]);
    },
    /** Des objets reviennent tels quels : leur étape les suit, à son rang, masquée si elle l’était. Le plan ne s’écrit qu’une fois. */
    rejoin(boardId, returned) {
      const byId = new Map(returned.map(item => [item.id, item]));
      const back = [];
      let moved = false;
      const steps = JSON.parse(storedSteps.get(boardId)?.steps ?? '[]').map(step => {
        const item = byId.get(step.id);
        if (!item || step.generation !== item.former && step.generation !== item.generation) return step;
        back.push(item);
        moved ||= step.generation === item.former;
        return { ...step, generation: item.generation };
      });
      if (moved) writeSteps(boardId, steps);
      for (const item of back) this.keep(boardId, item, item.saved);
      return back.length > 0;
    },
    /** Étapes que suit une présentation commune, dans l’ordre du plan. */
    sharedDeck: boardId => transaction(() => {
      const live = liveSteps(boardId);
      // `watched` : objets inscrits au plan, montrables ou non. Eux seuls, et les traits d’un croquis, peuvent le changer.
      return { steps: publicOutline(boardId, live, everyStep).steps, watched: new Set([...live.map(step => step.id), ...absentSteps(boardId).keys()]),
        sketches: live.some(step => (step.currentKind ?? step.kind) === 'pen') };
    }, 'DEFERRED'),
    /** Le plan d’un visiteur qui présente pour lui-même, sans titre ni consigne. L’appelant a établi son droit et retire les étapes masquées. */
    visitorDeck(boardId, breakoutActive) {
      requireAvailable(boardId, breakoutActive);
      return currentOutline(boardId, everyStep).steps.map(({ id }) => ({ id }));
    },
    covers: covers.list,
    /** Étapes masquées, et celles supprimées sous leur rideau : une version d’avant peut les ramener. */
    everHidden: boardId => [...covers.list(boardId), ...covers.deleted(boardId)].map(({ id }) => id),
    /** Dans un tableau neuf, masque ces objets comme ils l’étaient dans leur origine. Le reste du plan ne suit pas une copie. */
    cover(boardId, ids) {
      const wanted = new Map(ids.map((id, rank) => [id, rank]));
      const steps = copiedSteps.all(boardId, JSON.stringify(ids)).sort((a, b) => wanted.get(a.id) - wanted.get(b.id));
      if (steps.length) writeSteps(boardId, steps.filter(({ id }) => wanted.has(id)).slice(0, stepLimit).map(step => storedStep({ ...step, kind: step.kind ?? undefined, hidden: true })));
    },
    hides: covers.hides,
    curtain: covers.curtain,
    placeCurtain: covers.placeCurtain,
    setCover: covers.set,
    requireRecoverable: covers.requireRecoverable,
    coverGuard: covers.guard,
    restoreCover: covers.restore,
    takeRestoredCovers: covers.takeRestored,
    noteRestoredCovers: covers.noteRestored,
    settleCovers: covers.settle,
    pinnedObject(boardId, id, generation, kind) {
      if (kind !== 'sticky' && kind !== 'text' && kind !== 'frame') return null;
      const row = pinnedObject.get(boardId, id, generation, kind);
      return row && !linkedCopy(boardId, id, generation) ? JSON.parse(row.payload) : null;
    },
    read(boardId, userId, principal, breakoutActive, options = {}) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        requireAvailable(boardId, breakoutActive);
        return projectedOutline(boardId, currentOutline(boardId, options), options);
      }, 'DEFERRED');
    },
    readInstruction(boardId, userId, target, principal, breakoutActive, { marks = false, ...options } = {}) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        requireAvailable(boardId, breakoutActive);
        const outline = currentOutline(boardId, options);
        requireOutlinedStep(outline, target);
        const instruction = instructions.read(boardId, target.objectId, target.generation);
        return { instruction: marks ? { ...instruction, marks: readInstructionMarks(marksOf(boardId, target), instruction.version) } : instruction,
          outlineVersion: outline.version };
      }, 'DEFERRED');
    },
    setInstruction(boardId, userId, input, principal, breakoutActive, options = {}) {
      return transaction(() => {
        const board = writeBoard(boardId, userId, input.draftScope, principal, breakoutActive);
        const outline = currentOutline(boardId, options);
        if (outline.version !== input.expectedOutlineVersion) throw outlineChanged();
        requireOutlinedStep(outline, input);
        if (input.generation > input.observedRevision || input.observedRevision > board.revision) throw outlineObjectChanged();
        const { marks } = input;
        const stored = marksOf(boardId, input);
        const version = instructions.read(boardId, input.objectId, input.generation).version;
        const former = readInstructionMarks(stored, version);
        const { instruction, changed } = instructions.change(boardId, input, marks && JSON.stringify(marks) !== JSON.stringify(former));
        const next = changed ? storedInstructionMarks(instruction.version, marks ?? []) : stored;
        // Seule cette étape change : les autres, même celles que le plan ne montre pas, restent telles quelles.
        if ((next ?? null) !== stored) {
          writeSteps(boardId, JSON.parse(storedSteps.get(boardId).steps).map(step =>
            step.id === input.objectId && step.generation === input.generation ? { ...step, marks: next } : step));
        }
        return { instruction: marks ? { ...instruction, marks } : instruction, changed, outlineVersion: outline.version };
      });
    },
    set(boardId, userId, input, principal, breakoutActive, options = {}) {
      const { expectedVersion, draftScope, observedRevision, objectId, action, anchorId, side, kind } = input;
      const { showTitles } = options;
      return transaction(() => {
        const board = writeBoard(boardId, userId, draftScope, principal, breakoutActive);
        const live = liveSteps(boardId);
        const current = publicOutline(boardId, live, options);
        if (current.version !== expectedVersion) throw outlineChanged();
        const result = (changed, outline = current) => ({ outline: projectedOutline(boardId, outline, options), changed });
        const save = steps => {
          saveOutline(boardId, steps);
          return result(true, currentOutline(boardId, options));
        };
        const pinned = current.steps.find(step => step.id === objectId);
        const candidate = action !== 'add' && pinned ? pinned : oneStep.get(boardId, objectId);
        if (!candidate || candidate.generation > observedRevision || observedRevision > board.revision
          || !supportsKind(candidate.kind ?? 'sticky', options) || (kind && kind !== (candidate.kind ?? 'sticky'))
          || candidate.sketch && !sketches.isSketch(boardId, candidate.sketch)
          || candidate !== pinned && candidate.kind === 'frame' && candidate.parentId !== null && !holdsNested(current, candidate.parentId, options)
          || linkedCopy(boardId, objectId, candidate.generation)) {
          throw outlineObjectChanged();
        }
        if (action === 'rename') {
          if (!showTitles) throw invalid('Format de titre indisponible.');
          requireOutlinedStep(current, input);
          return result(titles.change(boardId, input));
        }
        // Edit the full live order. Hidden, nested and unnegotiated steps keep their metadata.
        const steps = [...live];
        if (action === 'move') {
          const siblings = current.steps.filter(step => step.parentId === candidate.parentId);
          const visibleFrom = siblings.findIndex(step => step.id === objectId);
          const visibleAnchor = siblings.findIndex(step => step.id === anchorId && step.generation <= observedRevision);
          if (visibleFrom < 0 || visibleAnchor < 0) throw outlineObjectChanged();
          if (visibleFrom === visibleAnchor + (side === 'after' ? 1 : -1)) return result(false);
          // Flat clients insert into the whole order. Nested moves only replace slots held by the same siblings.
          const ids = new Set(siblings.map(item => item.id));
          const order = options.nesting ? steps.filter(step => ids.has(step.id)) : steps;
          const from = order.findIndex(step => step.id === objectId);
          const [step] = order.splice(from, 1);
          const anchor = order.findIndex(item => item.id === anchorId);
          order.splice(anchor + Number(side === 'after'), 0, step);
          if (!options.nesting) return save(order);
          let index = 0;
          return save(steps.map(item => ids.has(item.id) ? order[index++] : item));
        }
        if (Boolean(pinned) === (action === 'add')
          || action === 'add' && candidate.sketch && live.some(step => step.sketch === candidate.sketch && step.eligible)) return result(false);
        if (action === 'remove') {
          const removed = live.find(step => step.id === objectId);
          const saved = save(steps.filter(step => step !== removed));
          if (!removed.hidden) return saved;
          recordEvent(boardId, 'board.outline_step.revealed', userId, { subjectId: objectId });
          return { ...saved, covers: covers.list(boardId) };
        }
        // An explicit pin after conversion replaces the old type, even in a full outline.
        const replaced = steps.findIndex(step => step.id === objectId && step.generation === candidate.generation);
        const former = steps[replaced];
        if (former) {
          steps.splice(replaced, 1);
          instructions.discard(boardId, objectId, candidate.generation);
          titles.discard(boardId, objectId, candidate.generation);
        }
        requireStepCapacity(boardId, steps);
        return save([...steps, { ...candidate, hidden: former?.hidden }]);
      });
    },
  };
}
