import { createHash } from 'node:crypto';
import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';

const stepLimit = 10_000;
const storedOutlineLimit = 2 * 1024 * 1024;

export const presentationOutlineSchema = `
  CREATE TABLE IF NOT EXISTS board_presentation_outlines (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    steps TEXT NOT NULL CHECK (length(CAST(steps AS BLOB)) <= ${storedOutlineLimit}
      AND json_valid(steps) AND json_type(steps) = 'array' AND json_array_length(steps) <= ${stepLimit})
  ) STRICT, WITHOUT ROWID;
`;

export function presentationOutlineInput(value) {
  const { expectedVersion, draftScope, observedRevision, objectId, action, anchorId, side } = requireRecord(value);
  if (Object.keys(value).length !== (action === 'move' ? 7 : 5) || typeof expectedVersion !== 'string' || !/^[0-9a-f]{64}$/u.test(expectedVersion)
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0 || !['add', 'remove', 'move'].includes(action)) {
    throw invalid('Modification du plan de présentation invalide.');
  }
  const command = { expectedVersion, draftScope: identifier(draftScope), observedRevision, objectId: identifier(objectId), action };
  if (action !== 'move') return command;
  const anchor = identifier(anchorId);
  if (anchor === command.objectId || (side !== 'before' && side !== 'after')) throw invalid('Indiquez un repère distinct pour le déplacement.');
  return { ...command, anchorId: anchor, side };
}

function publicOutline(boardId, steps) {
  const references = steps.map(({ id, generation }) => [id, generation]);
  const version = createHash('sha256').update(JSON.stringify([boardId, references])).digest('hex');
  return { version, steps: references.map(([id, generation]) => ({ id, generation })) };
}

const eligibleNote = `
  item.deleted = 0 AND json_extract(item.payload, '$.type') = 'sticky'
  AND json_extract(item.payload, '$.opacity') IS NOT 0
  AND json_extract(item.payload, '$.groupId') IS NULL
  AND json_extract(item.payload, '$.frameParentId') IS NULL
  AND json_extract(item.payload, '$.prototypeTargetId') IS NULL
  AND json_extract(item.payload, '$.prototypeBranch') IS NULL
  AND json_extract(item.payload, '$.prototypeControl') IS NULL
`;

const outlineObjectChanged = () => new RequestError(409, 'presentation_outline_object_changed',
  'Un repère a changé ou ne peut plus faire partie du plan.');

export function createPresentationOutline(db, { transaction, requireBoard, requireWriteBoard, replicationRestricted, privateRoundActive, linkedCopy }) {
  const currentSteps = db.prepare(`
    SELECT item.id, item.created_revision AS generation
    FROM board_presentation_outlines outline
    JOIN json_each(outline.steps) rank
    JOIN board_objects item ON item.board_id = outline.board_id AND item.id = json_extract(rank.value, '$.id')
      AND item.created_revision = json_extract(rank.value, '$.generation')
    WHERE outline.board_id = ? AND ${eligibleNote}
    ORDER BY rank.key
  `);
  const oneStep = db.prepare(`
    SELECT item.id, item.created_revision AS generation FROM board_objects item
    WHERE item.board_id = ? AND item.id = ? AND ${eligibleNote}
  `);
  const pinnedNote = db.prepare(`
    SELECT item.payload FROM board_presentation_outlines outline
    JOIN json_each(outline.steps) rank
    JOIN board_objects item ON item.board_id = outline.board_id AND item.id = json_extract(rank.value, '$.id')
      AND item.created_revision = json_extract(rank.value, '$.generation')
    WHERE outline.board_id = ? AND item.id = ? AND item.created_revision = ? AND ${eligibleNote}
  `);
  const write = db.prepare(`
    INSERT INTO board_presentation_outlines (board_id, steps) VALUES (?, ?)
    ON CONFLICT(board_id) DO UPDATE SET steps = excluded.steps
  `);
  const clear = db.prepare('DELETE FROM board_presentation_outlines WHERE board_id = ?');

  function requireAvailable(boardId, breakoutActive) {
    if (breakoutActive || privateRoundActive(boardId)) {
      throw new RequestError(409, 'presentation_outline_workshop', 'Le plan de présentation est indisponible pendant le tour privé ou en salle de sous-groupe.');
    }
  }

  function outlineFor(boardId) {
    const steps = currentSteps.all(boardId).filter(({ id, generation }) => !linkedCopy(boardId, id, generation));
    return publicOutline(boardId, steps);
  }

  return {
    pinnedNote(boardId, id, generation) {
      const row = pinnedNote.get(boardId, id, generation);
      return row && !linkedCopy(boardId, id, generation) ? JSON.parse(row.payload) : null;
    },
    read(boardId, userId, principal, breakoutActive) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        requireAvailable(boardId, breakoutActive);
        return outlineFor(boardId);
      }, 'DEFERRED');
    },
    set(boardId, userId, { expectedVersion, draftScope, observedRevision, objectId, action, anchorId, side }, principal, breakoutActive) {
      return transaction(() => {
        const board = requireWriteBoard(boardId, userId, draftScope, principal);
        requireAvailable(boardId, breakoutActive);
        if (replicationRestricted(board)) {
          throw new RequestError(403, 'presentation_outline_replication_restricted', 'La classification réserve la modification du plan au propriétaire.');
        }
        const current = outlineFor(boardId);
        if (current.version !== expectedVersion) {
          throw new RequestError(409, 'presentation_outline_changed', 'Le plan de présentation a changé. Relisez-le avant de réessayer.');
        }
        const candidate = oneStep.get(boardId, objectId);
        if (!candidate || candidate.generation > observedRevision || observedRevision > board.revision
          || linkedCopy(boardId, objectId, candidate.generation)) {
          throw outlineObjectChanged();
        }
        if (action === 'move') {
          const steps = current.steps.slice();
          const from = steps.findIndex(step => step.id === objectId);
          if (from < 0) throw outlineObjectChanged();
          const [step] = steps.splice(from, 1);
          const anchor = steps.findIndex(item => item.id === anchorId && item.generation <= observedRevision);
          if (anchor < 0) throw outlineObjectChanged();
          const destination = anchor + Number(side === 'after');
          if (destination === from) return { outline: current, changed: false };
          steps.splice(destination, 0, step);
          write.run(boardId, JSON.stringify(steps));
          return { outline: publicOutline(boardId, steps), changed: true };
        }
        const included = current.steps.some(step => step.id === objectId);
        if (included === (action === 'add')) return { outline: current, changed: false };
        if (action === 'add' && current.steps.length >= stepLimit) {
          throw new RequestError(409, 'presentation_outline_limit', 'Le plan de présentation accepte jusqu’à 10 000 post-it.');
        }
        const steps = action === 'add' ? [...current.steps, candidate] : current.steps.filter(step => step.id !== objectId);
        if (steps.length) write.run(boardId, JSON.stringify(steps));
        else clear.run(boardId);
        return { outline: publicOutline(boardId, steps), changed: true };
      });
    },
  };
}
