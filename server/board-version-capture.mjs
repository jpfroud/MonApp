import { Worker } from 'node:worker_threads';
import { boardBackgroundInput, defaultBoardBackground } from './board-appearance.mjs';
import { prepareActiveRichTextRows } from './board-rich-text-store.mjs';
import { prepareActiveHighlights, versionHighlights } from './board-text-highlights.mjs';
import { createVersionExtrasReader } from './version-extras.mjs';
import { prepareActiveTableTextFormatRows } from './board-rich-table-cells.mjs';
import { prepareActiveTableFields } from './board-table-fields.mjs';
import { tableFieldLayoutWithoutFormulas, tableFormulaDefinitions } from './table-field-data.mjs';
import { plannerColumnFields, plannerFrame } from './planner.mjs';
import { frameRootFrames } from './frame-hierarchy.mjs';
import { authoritativeOrder } from './presentation-sequence.mjs';
import { timelineMilestoneBodyLimit } from './timeline-milestones.mjs';
import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';

export const maximumVersionObjects = 10_000;
export const maximumVersionSnapshotBytes = 16 * 1024 * 1024;
export const maximumVersionPresentationBytes = 2 * 1024 * 1024;
export const maximumVersionTableFieldBytes = 8 * 1024 * 1024;
export const maximumVersionRichTextBytes = maximumVersionSnapshotBytes;
const maximumCaptureBytes = maximumVersionSnapshotBytes + maximumVersionPresentationBytes
  + maximumVersionTableFieldBytes + maximumVersionRichTextBytes + timelineMilestoneBodyLimit;
const maximumWaiting = 2;
const captureDeadline = 5_000;

export function versionQuotaExceeded() {
  return new RequestError(409, 'version_quota', 'Un tableau peut conserver 20 versions manuelles et jusqu’à 64 Mio pour ces versions.');
}

const missingBoard = () => new RequestError(404, 'board_not_found', 'Tableau introuvable.');
const forbidden = () => new RequestError(403, 'forbidden', 'Cette action requiert une autorisation supplémentaire.');
const captureChanged = () => new RequestError(409, 'version_capture_changed', 'Les droits du tableau ont changé pendant la capture. Rouvrez le tableau.');
const captureTooLarge = () => new RequestError(409, 'version_too_large', 'Une version accepte jusqu’à 10 000 objets et 16 Mio.');
const unavailable = () => new RequestError(503, 'version_capture_unavailable', 'La capture de version est momentanément indisponible. Réessayez.');
const busy = () => new RequestError(429, 'version_capture_busy', 'Des versions sont déjà en cours de capture. Réessayez dans un instant.');
const captureErrors = new Map([
  ['board_not_found', missingBoard], ['forbidden', forbidden], ['version_capture_changed', captureChanged],
  ['version_too_large', captureTooLarge], ['version_quota', versionQuotaExceeded],
  ['invalid_request', () => invalid('Parcours de présentation invalide.')],
]);

export function captureVersionObjects(rows, byteBudget = maximumVersionSnapshotBytes) {
  if (byteBudget < 2) throw versionQuotaExceeded();
  let bytes = 2;
  const objects = [];
  for (const { payload } of rows) {
    bytes += Buffer.byteLength(payload) + (objects.length ? 1 : 0);
    if (objects.length >= maximumVersionObjects || bytes > maximumVersionSnapshotBytes) throw captureTooLarge();
    if (bytes > byteBudget) throw versionQuotaExceeded();
    objects.push(payload);
  }
  return { snapshot: `[${objects.join(',')}]`, bytes, objectCount: objects.length };
}

export function captureVersionPresentation(value, objectCount) {
  if (value === null || value === undefined) return null;
  const { frameIds, background } = requireRecord(value);
  if (!Array.isArray(frameIds) || frameIds.length > objectCount) throw invalid('Parcours de présentation invalide.');
  const ids = Array.from(frameIds, identifier);
  if (new Set(ids).size !== ids.length) throw invalid('Parcours de présentation invalide.');
  return ids.length ? JSON.stringify({ frameIds: ids, background: boardBackgroundInput(background) }) : null;
}

export function captureVersionTableFields(layouts) {
  if (!layouts.size) return null;
  const fields = JSON.stringify(Array.from(layouts, ([objectId, { fields, rowLayout }]) => {
    const formulaFields = tableFormulaDefinitions(fields);
    return { objectId, fields: tableFieldLayoutWithoutFormulas(fields), ...(formulaFields.length && { formulaFields }),
      ...(rowLayout && { rowLayout }) };
  }));
  if (Buffer.byteLength(fields) > maximumVersionTableFieldBytes) throw captureTooLarge();
  return fields;
}

function captureVersionFormats(rows, byteBudget, formatBudget) {
  let bytes = 2;
  const entries = [];
  for (const { object_id: objectId, format } of rows) {
    const entry = `{"objectId":${JSON.stringify(objectId)},"format":${format}}`;
    bytes += Buffer.byteLength(entry) + (entries.length ? 1 : 0);
    if (bytes > formatBudget) throw captureTooLarge();
    if (bytes > byteBudget) throw versionQuotaExceeded();
    entries.push(entry);
  }
  return entries.length ? `[${entries.join(',')}]` : null;
}

export function createVersionTextFormatsReader(db) {
  const labels = prepareActiveRichTextRows(db);
  const cells = prepareActiveTableTextFormatRows(db);
  const marked = prepareActiveHighlights(db);
  const readExtras = createVersionExtrasReader(db);
  return (boardId, byteBudget, options) => {
    const richText = captureVersionFormats(labels.iterate(boardId), byteBudget, maximumVersionRichTextBytes);
    const labelBytes = Buffer.byteLength(richText ?? '');
    const tableTextFormats = captureVersionFormats(cells.iterate(boardId), byteBudget - labelBytes, maximumVersionRichTextBytes - labelBytes);
    const cellBytes = Buffer.byteLength(tableTextFormats ?? '');
    const highlights = versionHighlights(marked.iterate(boardId), bytes => {
      if (labelBytes + cellBytes + bytes > maximumVersionRichTextBytes) throw captureTooLarge();
      if (labelBytes + cellBytes + bytes > byteBudget) throw versionQuotaExceeded();
    });
    const markedBytes = labelBytes + cellBytes + Buffer.byteLength(highlights ?? '');
    const extras = readExtras(boardId, bytes => {
      if (markedBytes + bytes > maximumVersionRichTextBytes) throw captureTooLarge();
      if (markedBytes + bytes > byteBudget) throw versionQuotaExceeded();
    }, options);
    return { richText, tableTextFormats, highlights, extras, formatBytes: markedBytes + Buffer.byteLength(extras ?? '') };
  };
}

export function prepareVersionOwnershipGeneration(db) {
  return db.prepare('SELECT COALESCE((SELECT id FROM board_ownership_transfers WHERE board_id = ? ORDER BY id DESC LIMIT 1), 0) AS generation');
}

export function prepareBoardVersionAnchor(db) {
  return db.prepare(`SELECT b.owner_id AS ownerId, b.revision, b.thumbnail_color AS thumbnailColor, m.role,
      s.draft_scope AS draftScope,
      COALESCE((SELECT id FROM board_ownership_transfers t WHERE t.board_id = b.id ORDER BY id DESC LIMIT 1), 0) AS ownershipGeneration
    FROM boards b JOIN board_members m ON m.board_id = b.id AND m.user_id = ?
    LEFT JOIN board_draft_scopes s ON s.board_id = b.id AND s.user_id = m.user_id
    WHERE b.id = ? AND b.archived = 0
      AND NOT EXISTS (SELECT 1 FROM scim_directory_users d WHERE d.user_id = m.user_id AND d.active = 0)`);
}

export function prepareAutomaticVersionBasis(db) {
  return db.prepare(`SELECT b.owner_id AS ownerId, b.revision, b.thumbnail_color AS thumbnailColor,
      s.draft_scope AS draftScope, j.due_at AS dueAt, j.retry_at AS retryAt, l.token,
      COALESCE((SELECT id FROM board_ownership_transfers t WHERE t.board_id = b.id ORDER BY id DESC LIMIT 1), 0) AS ownershipGeneration
    FROM board_version_jobs j JOIN boards b ON b.id = j.board_id
    LEFT JOIN board_version_job_leases l ON l.board_id = j.board_id
    LEFT JOIN board_draft_scopes s ON s.board_id = b.id AND s.user_id = b.owner_id
    WHERE j.board_id = ? AND b.archived = 0`);
}

export function sameAutomaticVersionClaim(current, expected) {
  return !!current && current.token === expected.token && current.dueAt === expected.dueAt && current.retryAt === expected.retryAt
    && current.ownerId === expected.ownerId && current.draftScope === expected.draftScope
    && current.ownershipGeneration === expected.ownershipGeneration;
}

function presentationSnapshot(frames, manifest, background, objectCount) {
  const roots = frameRootFrames(frames.map(plannerFrame)).map(({ id, generation }) => ({ id, generation }));
  const frameIds = authoritativeOrder(roots, manifest).filter(frame => !frame.omitted).map(frame => frame.id);
  return captureVersionPresentation({ frameIds, background }, objectCount);
}

function createVersionSceneReader(db) {
  const objects = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND deleted = 0 ORDER BY created_revision, id');
  const activeTableFields = prepareActiveTableFields(db);
  const readFormats = createVersionTextFormatsReader(db);
  return (boardId, byteBudget, options) => {
    const content = captureVersionObjects(objects.iterate(boardId), byteBudget);
    const tableFields = captureVersionTableFields(activeTableFields(boardId));
    const tableFieldBytes = Buffer.byteLength(tableFields ?? '');
    if (content.bytes + tableFieldBytes > byteBudget) throw versionQuotaExceeded();
    const { formatBytes, ...formats } = readFormats(boardId, byteBudget - content.bytes - tableFieldBytes, options);
    return { content, tableFields, formats, sidecarBytes: tableFieldBytes + formatBytes };
  };
}

// The caller's transaction pins the board revision and every side table read below.
export function createBoardVersionReader(db) {
  const anchor = prepareBoardVersionAnchor(db);
  const readScene = createVersionSceneReader(db);
  const frames = db.prepare(`SELECT id, 'frame' AS type, created_revision AS generation, json_extract(payload, '$.frameParentId') AS frameParentId, ${plannerColumnFields}
    FROM board_objects WHERE board_id = ? AND deleted = 0 AND json_extract(payload, '$.type') = 'frame' ORDER BY created_revision, id`);
  const sequence = db.prepare('SELECT frames FROM board_presentation_sequences WHERE board_id = ?');
  const appearance = db.prepare('SELECT background FROM board_appearance WHERE board_id = ?');
  const timeline = db.prepare('SELECT milestones FROM board_timeline_milestones WHERE board_id = ?');
  return function read(boardId, expected, byteBudget = maximumCaptureBytes) {
    if (!db.isTransaction) throw new Error('Version capture requires a SQLite transaction');
    const board = anchor.get(expected.ownerId, boardId);
    if (!board) throw missingBoard();
    if (board.role !== 'owner' || board.ownerId !== expected.ownerId) throw forbidden();
    if (board.draftScope !== expected.draftScope || board.ownershipGeneration !== expected.ownershipGeneration) throw captureChanged();

    const milestones = timeline.get(boardId)?.milestones ?? '[]';
    const timelineBytes = Buffer.byteLength(milestones);
    if (timelineBytes > timelineMilestoneBodyLimit) throw unavailable();
    const { content: captured, tableFields, formats, sidecarBytes } = readScene(boardId, byteBudget - timelineBytes);
    const remaining = byteBudget - timelineBytes - sidecarBytes;
    const liveFrames = frames.all(boardId);
    const presentation = liveFrames.length ? presentationSnapshot(liveFrames,
      JSON.parse(sequence.get(boardId)?.frames ?? '[]'), appearance.get(boardId)?.background ?? defaultBoardBackground,
      captured.objectCount) : null;
    if (presentation && captured.bytes + Buffer.byteLength(presentation) > remaining) throw versionQuotaExceeded();
    return { revision: board.revision, thumbnailColor: board.thumbnailColor, ...captured, presentation, milestones, tableFields, ...formats };
  };
}

export function createAutomaticBoardVersionReader(db) {
  const basis = prepareAutomaticVersionBasis(db);
  const readScene = createVersionSceneReader(db);
  return function read(boardId, expected, byteBudget) {
    if (!db.isTransaction) throw new Error('Version capture requires a SQLite transaction');
    const board = basis.get(boardId);
    if (!sameAutomaticVersionClaim(board, expected)) throw captureChanged();
    try {
      const { content, tableFields, formats } = readScene(boardId, byteBudget, { withMilestones: true });
      return { revision: board.revision, thumbnailColor: board.thumbnailColor, ...content, tableFields, ...formats };
    } catch (error) {
      if (error instanceof RequestError && ['version_too_large', 'version_quota'].includes(error.code)) {
        return { revision: board.revision, oversized: true };
      }
      throw error;
    }
  };
}

function assertAnchor(value) {
  if (typeof value?.draftScope !== 'string' || !Number.isSafeInteger(value.ownershipGeneration) || value.ownershipGeneration < 0) {
    throw captureChanged();
  }
  return { ownerId: identifier(value.ownerId), draftScope: identifier(value.draftScope), ownershipGeneration: value.ownershipGeneration };
}

function assertAutomaticAnchor(value) {
  if (!Number.isSafeInteger(value?.dueAt) || !Number.isSafeInteger(value.retryAt)
    || !Number.isSafeInteger(value.ownershipGeneration) || value.ownershipGeneration < 0) throw captureChanged();
  return { ownerId: identifier(value.ownerId), draftScope: value.draftScope === null ? null : identifier(value.draftScope),
    ownershipGeneration: value.ownershipGeneration, dueAt: value.dueAt, retryAt: value.retryAt, token: identifier(value.token) };
}

function validCapture(result, automatic) {
  if (!result || !Number.isSafeInteger(result.revision) || result.revision < 0) return false;
  if (automatic && result.oversized === true) return true;
  if (typeof result.thumbnailColor !== 'string'
    || !Number.isSafeInteger(result.objectCount) || result.objectCount < 0 || result.objectCount > maximumVersionObjects
    || typeof result.snapshot !== 'string' || !Number.isSafeInteger(result.bytes) || result.bytes < 2
    || result.snapshot.length > result.bytes || result.bytes > maximumVersionSnapshotBytes
    || result.tableFields !== null && (typeof result.tableFields !== 'string' || Buffer.byteLength(result.tableFields) > maximumVersionTableFieldBytes)
    || result.richText !== null && typeof result.richText !== 'string'
    || result.tableTextFormats !== null && typeof result.tableTextFormats !== 'string'
    || result.highlights !== null && typeof result.highlights !== 'string'
    || result.extras !== null && typeof result.extras !== 'string'
    || Buffer.byteLength(result.richText ?? '') + Buffer.byteLength(result.tableTextFormats ?? '')
      + Buffer.byteLength(result.highlights ?? '') + Buffer.byteLength(result.extras ?? '') > maximumVersionRichTextBytes) return false;
  return automatic || (result.presentation === null || (typeof result.presentation === 'string'
    && result.presentation.length <= maximumVersionPresentationBytes))
    && typeof result.milestones === 'string' && result.milestones.length <= timelineMilestoneBodyLimit;
}

export function createBoardVersionCaptureExecutor(databasePath) {
  if (typeof databasePath !== 'string' || !databasePath || databasePath === ':memory:') {
    throw new TypeError('La capture de version en parallèle exige une base persistante.');
  }
  const queue = [];
  let reader;
  let closing;
  let closed = false;
  let keepWarm = false;
  let nextId = 0;

  function settle(job, error, result) {
    if (job.settled) return;
    job.settled = true;
    clearTimeout(job.timer);
    job.signal?.removeEventListener('abort', job.abort);
    if (error) job.reject(error);
    else job.resolve(result);
  }

  function cancel(job, error) {
    settle(job, error);
    if (reader?.job === job) {
      stop(reader, true);
    } else {
      const index = queue.indexOf(job);
      if (index !== -1) queue.splice(index, 1);
    }
  }

  function stop(state, replace = false) {
    state.worker.ref();
    if (state.stopping) return;
    state.stopping = true;
    state.replace = replace;
    void state.worker.terminate().catch(() => {});
  }

  function dispatch(state) {
    if (!state.ready || !state.job) return;
    const job = state.job;
    if (performance.now() >= job.deadline) return cancel(job, unavailable());
    try {
      state.worker.postMessage({ type: 'capture', id: job.id, boardId: job.boardId, anchor: job.anchor, byteBudget: job.byteBudget,
        ...(job.automatic && { mode: 'automatic' }) });
    } catch {
      settle(job, unavailable());
      stop(state);
    }
  }

  function receive(state, reply) {
    if (state.stopping) return;
    if (reply?.type === 'ready' && !state.ready) {
      state.ready = true;
      dispatch(state);
      return;
    }
    const job = state.job;
    if (!job || reply?.type !== 'capture-result' || reply.id !== job.id) {
      if (job) settle(job, unavailable());
      stop(state);
      return;
    }
    if (performance.now() >= job.deadline) return cancel(job, unavailable());
    state.job = undefined;
    const error = validCapture(reply.result, job.automatic) ? null : captureErrors.get(reply.code)?.() ?? unavailable();
    settle(job, error, error ? undefined : reply.result);
    pump();
  }

  function spawn() {
    let worker;
    try {
      worker = new Worker(new URL('./board-version-capture-worker.mjs', import.meta.url), {
        workerData: { databasePath },
      });
    } catch {
      return undefined;
    }
    const state = { worker, ready: false };
    reader = state;
    state.exited = new Promise(done => {
      worker.on('message', reply => receive(state, reply));
      worker.once('error', () => {
        state.stopping = true;
        if (state.job) settle(state.job, unavailable());
      });
      worker.once('exit', () => {
        reader = undefined;
        if (state.job) settle(state.job, unavailable());
        done();
        if (!closed && keepWarm && state.replace && !queue.length) spawn();
        else pump();
      });
    });
    worker.unref();
    return state;
  }

  function pump() {
    if (closed || reader?.stopping || reader?.job) return;
    const job = queue.shift();
    if (!job) {
      reader?.worker.unref();
      return;
    }
    if (performance.now() >= job.deadline) {
      settle(job, unavailable());
      pump();
      return;
    }
    const state = reader ?? spawn();
    if (!state) {
      settle(job, unavailable());
      pump();
      return;
    }
    state.job = job;
    state.worker.ref();
    dispatch(state);
  }

  function automaticAvailable() {
    return !closed && !reader?.stopping && !reader?.job && queue.length === 0;
  }

  async function enqueue(boardId, anchor, automatic, { byteBudget = maximumCaptureBytes, signal } = {}) {
    signal?.throwIfAborted();
    if (closed) throw unavailable();
    if (automatic ? !automaticAvailable() : queue.length >= maximumWaiting) throw busy();
    if (!Number.isSafeInteger(byteBudget) || byteBudget < 0) throw versionQuotaExceeded();
    const requestedBoard = identifier(boardId);
    const expected = automatic ? assertAutomaticAnchor(anchor) : assertAnchor(anchor);
    return new Promise((resolveCapture, rejectCapture) => {
      const job = { id: ++nextId, boardId: requestedBoard, anchor: expected, automatic, byteBudget, signal,
        deadline: performance.now() + captureDeadline, resolve: resolveCapture, reject: rejectCapture };
      job.abort = () => cancel(job, signal.reason instanceof Error ? signal.reason : unavailable());
      job.timer = setTimeout(() => cancel(job, unavailable()), captureDeadline).unref();
      signal?.addEventListener('abort', job.abort, { once: true });
      queue.push(job);
      pump();
    });
  }

  return {
    warm() {
      if (closed) return;
      keepWarm = true;
      if (!reader) spawn();
    },
    automaticAvailable,
    capture(boardId, anchor, options) { return enqueue(boardId, anchor, false, options); },
    captureAutomatic(boardId, anchor, options) { return enqueue(boardId, anchor, true, options); },
    close() {
      if (closing) return closing;
      closed = true;
      for (const job of queue.splice(0)) settle(job, unavailable());
      if (reader) {
        closing = reader.exited;
        if (reader.job) settle(reader.job, unavailable());
        stop(reader);
      } else closing = Promise.resolve();
      return closing;
    },
  };
}
