import { heldColumns, plannerColumnFields, plannerFrame } from './planner.mjs';
import { createHash } from 'node:crypto';
import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';

const frameLimit = 10_000;
export const presentationSequenceBodyLimit = 2 * 1024 * 1024;

export const presentationSequenceSchema = `
  CREATE TABLE IF NOT EXISTS board_presentation_sequences (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    frames TEXT NOT NULL CHECK (length(CAST(frames AS BLOB)) <= ${presentationSequenceBodyLimit} AND json_valid(frames))
  ) STRICT, WITHOUT ROWID;
`;

export function presentationFramesInput(value) {
  if (!Array.isArray(value) || value.length > frameLimit) throw invalid('Une séquence accepte jusqu’à 10 000 zones.');
  const ids = new Set();
  return value.map(item => {
    const { id: inputId, omitted } = requireRecord(item);
    const id = identifier(inputId);
    if (typeof omitted !== 'boolean' || Object.keys(item).length !== 2 || ids.has(id)) {
      throw invalid('Chaque zone de la séquence doit apparaître une seule fois avec son état de visibilité.');
    }
    ids.add(id);
    return { id, omitted };
  });
}

export function presentationSequenceInput(value) {
  const { expectedVersion, draftScope, frames } = requireRecord(value);
  if (typeof expectedVersion !== 'string' || !/^[0-9a-f]{64}$/u.test(expectedVersion) || Object.keys(value).length !== 3) {
    throw invalid('Version de la séquence invalide.');
  }
  return { expectedVersion, draftScope: identifier(draftScope), frames: presentationFramesInput(frames) };
}

export function authoritativeOrder(live, manifest) {
  const remaining = new Map(live.map(frame => [frame.id, frame]));
  const frames = [];
  for (const rank of manifest) {
    const frame = remaining.get(rank.id);
    if (frame?.generation !== rank.generation) continue;
    frames.push({ ...frame, omitted: rank.omitted });
    remaining.delete(rank.id);
  }
  return frames.concat([...remaining.values()]);
}

function allLiveFrames(live, requested) {
  const mismatch = () => invalid('La séquence doit contenir exactement les zones présentes sur le tableau.');
  if (live.length !== requested.length) throw mismatch();
  const remaining = new Map(live.map(frame => [frame.id, frame]));
  return requested.map(({ id, omitted }) => {
    const frame = remaining.get(id);
    if (!frame) throw mismatch();
    remaining.delete(id);
    return { ...frame, omitted };
  });
}

function publicSequence(boardId, frames) {
  const projection = frames.map(({ id, generation, omitted }) => [id, generation, omitted]);
  const version = createHash('sha256').update(JSON.stringify([boardId, projection])).digest('hex');
  return { version, frames: frames.map(({ id, omitted }) => ({ id, omitted })) };
}

export function createPresentationSequences(db, { requireBoard, requireWriteBoard, canFacilitate, transaction }) {
  const liveFrames = `FROM board_objects
    WHERE board_id = ? AND deleted = 0 AND json_extract(payload, '$.type') = 'frame'
    ORDER BY created_revision, id LIMIT ${frameLimit + 1}`;
  const liveRows = db.prepare(`SELECT id, created_revision AS generation ${liveFrames}`);
  const parentColumn = "json_extract(payload, '$.frameParentId') AS parentId";
  const sharedRows = db.prepare(`SELECT id, created_revision AS generation, ${parentColumn}, ${plannerColumnFields} ${liveFrames}`);
  const oneFrame = db.prepare(`SELECT created_revision AS generation, ${parentColumn} FROM board_objects
    WHERE board_id = ? AND id = ? AND deleted = 0 AND json_extract(payload, '$.type') = 'frame'`);
  const readManifest = db.prepare('SELECT frames FROM board_presentation_sequences WHERE board_id = ?');
  const omittedRankedFrames = db.prepare(`SELECT json_extract(rank.value, '$.id') AS id,
      json_extract(rank.value, '$.generation') AS generation
    FROM board_presentation_sequences AS manifest JOIN json_each(manifest.frames) AS rank
    WHERE manifest.board_id = ? AND json_extract(rank.value, '$.omitted') = 1
      AND json_extract(rank.value, '$.id') IN (SELECT value FROM json_each(?))`);
  const writeManifest = db.prepare(`INSERT INTO board_presentation_sequences (board_id, frames) VALUES (?, ?)
    ON CONFLICT(board_id) DO UPDATE SET frames = excluded.frames`);
  const removeManifest = db.prepare('DELETE FROM board_presentation_sequences WHERE board_id = ?');
  const copiedRanks = db.prepare(`SELECT source.id, target.created_revision AS generation,
      json_extract(rank.value, '$.omitted') AS omitted
    FROM board_presentation_sequences manifest
    JOIN json_each(manifest.frames) rank
    JOIN board_objects source ON source.board_id = manifest.board_id
      AND source.id = json_extract(rank.value, '$.id')
      AND source.created_revision = json_extract(rank.value, '$.generation') AND source.deleted = 0
    JOIN board_objects target ON target.board_id = ? AND target.id = source.id AND target.deleted = 0
    WHERE manifest.board_id = ? ORDER BY rank.key`);

  function readLiveFrames(boardId, statement = liveRows) {
    const frames = statement.all(boardId);
    if (frames.length > frameLimit) {
      throw new RequestError(409, 'presentation_sequence_limit', 'La séquence accepte jusqu’à 10 000 zones actives.');
    }
    if (statement !== sharedRows) return frames.map(frame => ({ ...frame, omitted: false }));
    const columns = heldColumns(frames.map(plannerFrame));
    return frames.map(({ id, generation, parentId }) => ({ id, generation, parentId, column: columns.has(id), omitted: false }));
  }

  function currentFrames(boardId, live) {
    const manifest = readManifest.get(boardId);
    return manifest ? authoritativeOrder(live, JSON.parse(manifest.frames)) : live;
  }

  function save(boardId, live, ordered) {
    if (ordered.some((frame, index) => frame.omitted || frame.id !== live[index].id)) {
      writeManifest.run(boardId, JSON.stringify(ordered));
    } else {
      removeManifest.run(boardId);
    }
  }

  return {
    captureNativeOrder(boardId) {
      const live = readLiveFrames(boardId);
      const current = currentFrames(boardId, live);
      return current.some(({ id, omitted }, index) => omitted || id !== live[index].id)
        ? current.map(({ id, omitted }) => ({ id, omitted })) : undefined;
    },
    captureFrameOrder(boardId) {
      return currentFrames(boardId, readLiveFrames(boardId)).filter(frame => !frame.omitted).map(frame => frame.id);
    },
    editableRootOrder(boardId) {
      return publicSequence(boardId, currentFrames(boardId, readLiveFrames(boardId, sharedRows))
        .filter(frame => frame.parentId == null && !frame.omitted && !frame.column));
    },
    sharedDeck(boardId) {
      return transaction(() => {
        const frames = readLiveFrames(boardId, sharedRows);
        const frameIds = new Set(frames.map(frame => frame.id));
        return currentFrames(boardId, frames).filter(({ id, parentId, omitted, column }) =>
          !omitted && !column && (parentId == null || parentId === id || !frameIds.has(parentId)))
          .map(({ id, generation }) => ({ id, generation }));
      }, 'DEFERRED');
    },
    rankedFrames(boardId, frameIds) {
      const omitted = new Map(omittedRankedFrames.all(boardId, JSON.stringify(frameIds)).map(rank => [rank.id, rank.generation]));
      return frameIds.map(id => {
        const frame = oneFrame.get(boardId, id);
        return frame && frame.parentId === null && omitted.get(id) !== frame.generation ? { id, generation: frame.generation } : null;
      });
    },
    isLiveRootFrame(boardId, id, generation) {
      const frame = oneFrame.get(boardId, id);
      return frame?.generation === generation && (frame.parentId == null || frame.parentId === id || !oneFrame.get(boardId, frame.parentId));
    },
    read(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        return publicSequence(boardId, currentFrames(boardId, readLiveFrames(boardId)));
      }, 'DEFERRED');
    },
    set(boardId, userId, { expectedVersion, draftScope, frames }, principal) {
      return transaction(() => {
        if (!canFacilitate(requireWriteBoard(boardId, userId, draftScope, principal), userId)) {
          throw new RequestError(403, 'presentation_sequence_facilitator_required', 'Seules les personnes qui animent le tableau changent l’ordre de présentation.');
        }
        const live = readLiveFrames(boardId);
        const current = publicSequence(boardId, currentFrames(boardId, live));
        if (current.version !== expectedVersion) {
          throw new RequestError(409, 'presentation_sequence_changed', 'La séquence de présentation a changé. Relisez les zones avant de réessayer.');
        }
        const ordered = allLiveFrames(live, frames);
        const sequence = publicSequence(boardId, ordered);
        const changed = sequence.version !== current.version;
        if (changed) save(boardId, live, ordered);
        return { sequence, changed };
      });
    },
    import(boardId, frames) {
      const live = readLiveFrames(boardId);
      save(boardId, live, allLiveFrames(live, frames));
    },
    copy(sourceBoardId, targetBoardId) {
      const frames = copiedRanks.all(targetBoardId, sourceBoardId);
      if (frames.length) writeManifest.run(targetBoardId, JSON.stringify(frames.map(({ id, generation, omitted }) => ({ id, generation, omitted: Boolean(omitted) }))));
    },
  };
}
