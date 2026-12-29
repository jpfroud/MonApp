import { normalizeObjectLink } from './object-link.mjs';
import { wordLinks } from './table-extras.mjs';
import { frameLevels } from './frame-paint-order.mjs';
import { normalizeTableFieldState } from './table-field-data.mjs';
import { readBoardRichTextLinks } from './board-rich-text.mjs';
import { normalizeStickySketch } from './sticky-sketch.mjs';
import { isPortableTableText, parseTableText, serializeTableText, tableTextLimit } from './table-text.mjs';
import { boardObjectInput, coordinate, identifier, invalid, isRecord, RequestError, requireRecord } from './validation.mjs';
import { spokenError } from './phrase.mjs';

const scalarSourceTypes = ['sticky', 'text', 'rect', 'ellipse', 'document', 'chart', 'code', 'table'];
const sourceTypes = new Set([...scalarSourceTypes, 'frame']);
const contentFields = [
  'text', 'color', 'fill', 'stroke', 'textColor', 'shape', 'strokeWidth', 'opacity', 'fontWeight', 'fontStyle', 'textAlign', 'fontSize',
];
const scalarTypesSql = scalarSourceTypes.map(type => `'${type}'`).join(', ');
const changedProjectionFields = ['type', ...contentFields]
  .map(field => `OLD.payload -> '$.${field}' IS NOT NEW.payload -> '$.${field}'`).join(' OR ');

const boardSyncedCopiesSchema = `
  CREATE TABLE IF NOT EXISTS board_synced_copies (
    board_id TEXT NOT NULL,
    id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    source_board_id TEXT NOT NULL,
    source_object_id TEXT NOT NULL,
    source_generation INTEGER NOT NULL,
    organization_id TEXT REFERENCES organizations(id),
    personal_owner_id TEXT REFERENCES users(id),
    actor_id TEXT NOT NULL REFERENCES users(id),
    digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
    PRIMARY KEY (board_id, id),
    FOREIGN KEY (board_id, id) REFERENCES board_objects(board_id, id),
    FOREIGN KEY (source_board_id, source_object_id) REFERENCES board_objects(board_id, id),
    CHECK (board_id <> source_board_id OR id <> source_object_id),
    CHECK ((organization_id IS NOT NULL) <> (personal_owner_id IS NOT NULL))
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_synced_copies_source_generation
    ON board_synced_copies(source_board_id, source_object_id, source_generation, board_id, id);

  CREATE TABLE IF NOT EXISTS board_synced_table_edit_receipts (
    actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    board_id TEXT NOT NULL,
    copy_id TEXT NOT NULL,
    digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
    revision INTEGER NOT NULL CHECK (revision > 0),
    PRIMARY KEY (actor_id, request_id),
    FOREIGN KEY (board_id, copy_id) REFERENCES board_synced_copies(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS board_synced_copy_source_versions (
    board_id TEXT NOT NULL,
    id TEXT NOT NULL,
    generation INTEGER NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    PRIMARY KEY (board_id, id, generation),
    FOREIGN KEY (board_id, id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS board_synced_copy_migrations (
    name TEXT PRIMARY KEY
  ) STRICT, WITHOUT ROWID;

  CREATE TRIGGER IF NOT EXISTS board_synced_copy_watch_source AFTER INSERT ON board_synced_copies
    BEGIN
      INSERT INTO board_synced_copy_source_versions(board_id, id, generation, revision)
        SELECT original.board_id, original.id, original.created_revision, 1 FROM board_objects original
        WHERE original.board_id = NEW.source_board_id AND original.id = NEW.source_object_id
          AND original.created_revision = NEW.source_generation AND original.deleted = 0
          AND CASE
            WHEN EXISTS (SELECT 1 FROM board_synced_copy_source_versions
              WHERE board_id = original.board_id AND id = original.id AND generation = original.created_revision) THEN 0
            WHEN json_valid(original.payload) THEN original.payload ->> '$.type' IN (${scalarTypesSql})
            ELSE 0 END
        ON CONFLICT DO NOTHING;
    END;

  CREATE TRIGGER IF NOT EXISTS board_synced_copy_change_source AFTER UPDATE OF payload ON board_objects
    WHEN NEW.deleted = 0 AND OLD.deleted = 0 AND NEW.created_revision = OLD.created_revision
      AND CASE WHEN EXISTS (SELECT 1 FROM board_synced_copy_source_versions
          WHERE board_id = NEW.board_id AND id = NEW.id AND generation = NEW.created_revision)
        THEN CASE WHEN json_valid(OLD.payload) AND json_valid(NEW.payload) THEN (${changedProjectionFields}) ELSE 1 END
        ELSE 0 END
    BEGIN
      UPDATE board_synced_copy_source_versions SET revision = revision + 1
        WHERE board_id = NEW.board_id AND id = NEW.id AND generation = NEW.created_revision;
    END;

  CREATE TRIGGER IF NOT EXISTS board_synced_copy_retire_source AFTER UPDATE OF deleted, created_revision ON board_objects
    WHEN NEW.deleted <> OLD.deleted OR NEW.created_revision <> OLD.created_revision
    BEGIN
      DELETE FROM board_synced_copy_source_versions
        WHERE board_id = OLD.board_id AND id = OLD.id AND generation = OLD.created_revision;
    END;
`;

const sourceVersionsBackfill = `
  INSERT INTO board_synced_copy_source_versions(board_id, id, generation, revision)
    SELECT DISTINCT original.board_id, original.id, original.created_revision, 1
      FROM board_synced_copies copy
      JOIN board_objects target ON target.board_id = copy.board_id AND target.id = copy.id
        AND target.created_revision = copy.revision AND target.deleted = 0
      JOIN board_objects original ON original.board_id = copy.source_board_id AND original.id = copy.source_object_id
        AND original.created_revision = copy.source_generation AND original.deleted = 0
    WHERE CASE
      WHEN EXISTS (SELECT 1 FROM board_synced_copy_source_versions
        WHERE board_id = original.board_id AND id = original.id AND generation = original.created_revision) THEN 0
      WHEN json_valid(original.payload) THEN original.payload ->> '$.type' IN (${scalarTypesSql})
      ELSE 0 END
    ON CONFLICT DO NOTHING;
`;

export const maximumSyncedCopies = 200;

export function initializeBoardSyncedCopies(db) {
  db.exec(boardSyncedCopiesSchema);
  const name = 'source-versions-1';
  if (db.prepare('SELECT 1 FROM board_synced_copy_migrations WHERE name = ?').get(name)) return;
  db.exec(sourceVersionsBackfill);
  db.prepare('INSERT INTO board_synced_copy_migrations (name) VALUES (?)').run(name);
}

const identifierPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const inputFields = ['id', 'sourceBoardId', 'sourceObjectId', 'draftScope', 'x', 'y'];
const lineTypes = new Set(['line', 'arrow', 'connector']);
const lineFields = ['points', 'lineRoute', 'lineAnchors', 'linePattern', 'lineStartArrow', 'lineEndArrow'];

function diagramType(type) { return type === 'pen' || lineTypes.has(type); }

function copyIdentifier(value) {
  if (typeof value !== 'string' || !identifierPattern.test(value)) throw invalid('Identifiant de copie liée invalide.');
  return value;
}

export function syncedCopyInput(raw) {
  const input = requireRecord(raw);
  if (Object.keys(input).length !== inputFields.length || inputFields.some(key => !Object.hasOwn(input, key))) {
    throw invalid('Création de copie liée invalide.');
  }
  return {
    id: copyIdentifier(input.id),
    sourceBoardId: copyIdentifier(input.sourceBoardId),
    sourceObjectId: identifier(input.sourceObjectId),
    draftScope: identifier(input.draftScope),
    x: coordinate(input.x),
    y: coordinate(input.y),
  };
}

export function syncedCellLinkInput(query) {
  const required = ['view', 'account', 'witness', 'row', 'column', 'start', 'end'];
  if (required.some(key => query.getAll(key).length !== 1) || query.getAll('frame').length > 1
    || [...query.keys()].some(key => !required.includes(key) && key !== 'frame') || query.get('view') !== 'cell-link') {
    throw invalid('Référence de lien de cellule invalide.');
  }
  const witness = query.get('witness');
  if (!/^"linked-[a-f0-9]{64}"$/u.test(witness)) throw invalid('Référence de lien de cellule invalide.');
  function index(key, minimum = 0) {
    const raw = query.get(key);
    if (!/^\d{1,7}$/u.test(raw ?? '')) throw invalid('Référence de lien de cellule invalide.');
    const value = Number(raw);
    if (value < minimum) throw invalid('Référence de lien de cellule invalide.');
    return value;
  }
  const start = index('start'), end = index('end', 1);
  if (end <= start) throw invalid('Référence de lien de cellule invalide.');
  return { accountId: identifier(query.get('account')), witness, row: index('row', 1), column: index('column'), start, end,
    ...(query.has('frame') && { frame: index('frame') }) };
}

export function resolveSyncedCellLink(projection, copyId, { witness, row, column, start, end, frame }) {
  const changed = () => new RequestError(409, 'synced_cell_link_changed', 'Ce lien de cellule a changé ou n’est plus disponible. Rouvrez l’aperçu.');
  if (projection.etag !== witness) throw changed();
  const copy = projection.copies?.find(entry => entry.id === copyId);
  const content = projection.materials?.[copy?.material]?.content;
  const preview = content?.type === 'frame' && Number.isInteger(frame) ? content.framePreview : undefined;
  const table = frame === undefined && content?.type === 'table' ? content : preview?.objects?.[frame];
  const formats = frame === undefined && table?.type === 'table' ? content?.tableTextFormats
    : preview?.tableTextFormats?.find(value => value.index === frame)?.cells;
  const text = table?.type === 'table' ? parseTableText(table.text)[row]?.[column] : undefined;
  const format = formats?.find(value => value.row === row && value.column === column)?.format;
  const here = link => link.start === start && link.end === end;
  const shown = typeof text === 'string' ? text.slice(start, end) : '';
  const link = typeof text === 'string' && (readBoardRichTextLinks(text, format).find(here) ?? (format ? undefined : wordLinks(table, row, column, parseTableText(table.text)).find(here))
    // Une adresse écrite à côté de mots mis en forme : elle ne mène qu’à ce qu’on lit.
    ?? (/^https?:\/\/\S+$/u.test(shown) && normalizeObjectLink(shown) ? { href: normalizeObjectLink(shown) } : undefined));
  if (!link) throw changed();
  return link.href;
}

const tableEditFields = ['id', 'draftScope', 'expectedText', 'expectedTableFields', 'text'];
export const syncedTableEditBodyLimit = 112 * 1024;

export function syncedTableEditInput(raw) {
  const input = requireRecord(raw);
  if (Object.keys(input).length !== tableEditFields.length || tableEditFields.some(key => !Object.hasOwn(input, key))) {
    throw invalid('Modification de grille synchronisée invalide.');
  }
  const { expectedText, text } = input;
  if (typeof text !== 'string' || text.length > tableTextLimit
    || (expectedText !== null && (typeof expectedText !== 'string' || expectedText.length > tableTextLimit))) {
    throw invalid('Le contenu de la grille dépasse la capacité disponible.');
  }
  let expectedTableFields;
  try {
    expectedTableFields = normalizeTableFieldState(input.expectedTableFields);
  } catch (error) {
    throw invalid(error.spoken ?? error.message);
  }
  return { id: copyIdentifier(input.id).toLowerCase(), draftScope: identifier(input.draftScope), expectedText, expectedTableFields, text };
}

export function validateSyncedTableEditText(expectedText, text) {
  const rows = parseTableText(text);
  try {
    if (serializeTableText(rows, text) !== text) throw spokenError('Enregistrez les cellules au format de grille Canevif.');
  } catch (error) {
    throw invalid(error.spoken ?? error.message);
  }
  const previous = parseTableText(expectedText);
  if (previous.length !== rows.length || previous[0].length !== rows[0].length) {
    throw invalid('Modifiez la structure de la grille sur son tableau d’origine.');
  }
}

/** `lineLooks` : les réglages de liaison ajoutés après coup que la page demandeuse sait lire. */
export function syncedCopyContent(raw, drawings = false, framePatterns = false, tableStyles = false, lineLooks = []) {
  try {
    const original = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!isRecord(original)) return null;
    const diagram = drawings && diagramType(original.type);
    if (!sourceTypes.has(original.type) && !diagram) return null;
    if (original.type === 'frame' && ![original.w, original.h].every(value => Number.isFinite(value) && value > 0 && value <= 1e6)) return null;
    // Les fonds et les fusions d’un tableau sont dans `points` : seuls les lecteurs qui les attendent les reçoivent.
    const styled = tableStyles && original.type === 'table' && original.points?.length;
    const visible = diagram || styled ? [...contentFields, ...(original.type === 'pen' || styled ? ['points'] : [...lineFields, ...lineLooks])] : contentFields;
    const fields = Object.fromEntries(visible.filter(key => Object.hasOwn(original, key)).map(key => [key, original[key]]));
    if (original.type === 'frame' && original.frameTitleHidden === true) delete fields.text;
    // La copie d’une grille n’a pas la bande de son titre : il reste au-dessus, sans couvrir les post-it.
    if (original.type === 'frame' && original.gridArea) delete fields.shape;
    const { id, x, y, w, h, ...content } = boardObjectInput({
      id: 'linked-copy-projection', type: original.type, x: 0, y: 0, w: 1, h: 1, ...fields,
    });
    if (content.type === 'table' && !isPortableTableText(content.text)) return null;
    if (framePatterns && content.type === 'frame' && ['solid', 'dashed', 'dotted'].includes(original.linePattern)) {
      content.linePattern = original.linePattern;
    }
    return content;
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof RequestError) return null;
    throw error;
  }
}

export const syncedFrameLimits = Object.freeze({ origins: 8, perFrameBytes: 128 * 1024, totalBytes: 512 * 1024 });

function insideFrame(root, x, y, right, bottom, padding = 0) {
  return x - padding <= root.x + root.w && y - padding <= root.y + root.h && right + padding >= root.x && bottom + padding >= root.y;
}

function drawingTouchesFrame(root, child, content) {
  const { x, y, w, h } = child;
  const points = content.type === 'pen' ? content.points : content.points?.slice(0, 2);
  const padding = (content.strokeWidth ?? 2.5) / 2;
  if (!points?.length) return insideFrame(root, x, y, x + w, y + h, padding);
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const point of points) {
    left = Math.min(left, x + point.x);
    top = Math.min(top, y + point.y);
    right = Math.max(right, x + point.x);
    bottom = Math.max(bottom, y + point.y);
  }
  if (content.type !== 'pen' && points.length === 1) {
    left = Math.min(left, x + w);
    top = Math.min(top, y + h);
    right = Math.max(right, x + w);
    bottom = Math.max(bottom, y + h);
  }
  return insideFrame(root, left, top, right, bottom, padding);
}

export function syncedFramePreview(root, descendants, availableBytes, readPayload, drawings, rankIds = false, includeNodes = false, framePatterns = false, includeSketches = false, lineLooks = []) {
  const preview = { width: root.w, height: root.h };
  if (availableBytes < 2) return { preview, bytes: 0 };
  const levels = frameLevels(descendants.filter(({ type }) => type === 'frame'));
  const ordered = descendants.filter(child => sourceTypes.has(child.type) || (drawings && diagramType(child.type)))
    .sort((a, b) => Number(b.type === 'frame') - Number(a.type === 'frame')
      || (levels.get(a.id) ?? 0) - (levels.get(b.id) ?? 0) || (a.layer ?? 0) - (b.layer ?? 0)
      || a.generation - b.generation || (a.id < b.id ? -1 : 1));
  const nodes = new Map();
  let estimatedBytes = 2;
  const byDependency = drawings ? [...ordered.filter(child => !lineTypes.has(child.type)), ...ordered.filter(child => lineTypes.has(child.type))] : ordered;
  for (const child of byDependency) {
    const { x, y, w, h } = child;
    if (![x, y, w, h].every(Number.isFinite)) continue;
    const drawing = diagramType(child.type);
    const line = lineTypes.has(child.type);
    if (!drawing && !insideFrame(root, x, y, x + w, y + h)) continue;
    const raw = readPayload(child);
    if (!raw) continue;
    const original = JSON.parse(raw);
    const content = syncedCopyContent(original, drawings, framePatterns, false, lineLooks);
    if (!content) continue;
    const fromId = line ? original.fromId : undefined;
    const toId = line ? original.toId : undefined;
    if ((drawing && !fromId && !toId && !drawingTouchesFrame(root, child, content)) || [fromId, toId].some(id => id !== undefined
      && (!nodes.has(id) || diagramType(nodes.get(id).object.type)))) continue;
    const object = { ...content, x: x - root.x, y: y - root.y, w, h };
    estimatedBytes += Buffer.byteLength(JSON.stringify(object)) + (nodes.size ? 1 : 0);
    if (estimatedBytes > availableBytes) return { preview, bytes: 0 };
    nodes.set(child.id, { object, fromId, toId,
      hasSketch: includeSketches && object.type === 'sticky' && Object.hasOwn(original, 'stickySketch') });
  }
  const active = ordered.filter(child => nodes.has(child.id));
  const indices = new Map(active.map((child, index) => [child.id, index]));
  const objects = active.map(child => {
    const { object, fromId, toId } = nodes.get(child.id);
    return { ...object, ...(fromId !== undefined && { fromIndex: indices.get(fromId) }), ...(toId !== undefined && { toIndex: indices.get(toId) }) };
  });
  // Use only included items, keeping the indices of the paint order independent.
  let idRanks;
  if (rankIds) {
    idRanks = [];
    for (const [rank, id] of [...indices.keys()].sort().entries()) idRanks[indices.get(id)] = rank;
  }
  const ranksBytes = idRanks ? Buffer.byteLength(`,"idRanks":${JSON.stringify(idRanks)}`) : 0;
  const bytes = Buffer.byteLength(JSON.stringify(objects)) + ranksBytes;
  if (bytes > availableBytes) return { preview, bytes: 0 };
  return { preview: { ...preview, objects, ...(idRanks && { idRanks }) }, bytes, ...(includeNodes && { nodes: active }),
    ...(includeSketches && { sketchIndices: active.flatMap((child, index) => nodes.get(child.id).hasSketch ? [index] : []) }) };
}

const scalarFormatBytes = Buffer.byteLength(',"textFormat":');
const frameFormatsBytes = Buffer.byteLength(',"textFormats":[]');

// Compose the optional formats after ordinary frame geometry fits its budget.
export function attachSyncedCopyTextFormats(sources, totalFrameBytes, readFormat) {
  let room = syncedFrameLimits.totalBytes - totalFrameBytes;
  let omitted = false;
  for (const { body, boardId, objectId, generation, frame } of sources) {
    if (!frame) {
      const format = readFormat(boardId, objectId, generation, body.content);
      if (!format) continue;
      const bytes = scalarFormatBytes + Buffer.byteLength(JSON.stringify(format));
      if (bytes > room) { omitted = true; continue; }
      body.textFormat = format;
      room -= bytes;
      continue;
    }
    const preview = body.content.framePreview;
    const textFormats = [];
    let frameRoom = syncedFrameLimits.perFrameBytes - frame.bytes;
    frame.nodes.forEach(({ id, generation }, index) => {
      const format = readFormat(boardId, id, generation, preview.objects[index]);
      if (!format) return;
      const entry = { index, format };
      const bytes = Buffer.byteLength(JSON.stringify(entry)) + (textFormats.length ? 1 : frameFormatsBytes);
      if (bytes > room || bytes > frameRoom) { omitted = true; return; }
      textFormats.push(entry);
      room -= bytes;
      frameRoom -= bytes;
      frame.bytes += bytes;
    });
    if (textFormats.length) preview.textFormats = textFormats;
  }
  return { omitted, room };
}

const frameSketchesBytes = Buffer.byteLength(',"stickySketches":[]');

function readSyncedSketch(raw) {
  if (!raw) return;
  try { return normalizeStickySketch(JSON.parse(raw).stickySketch); }
  catch (error) {
    if (!(error instanceof TypeError || error instanceof SyntaxError)) throw error;
  }
}

export function attachSyncedFrameSketches(sources, room, readPayload) {
  for (const { boardId, frame } of sources) {
    const stickySketches = [];
    let frameRoom = syncedFrameLimits.perFrameBytes - frame.bytes;
    for (const index of frame.sketchIndices) {
      const overhead = stickySketches.length ? 1 : frameSketchesBytes;
      if (overhead >= Math.min(room, frameRoom)) break;
      const { id, generation } = frame.nodes[index];
      const strokes = readSyncedSketch(readPayload(boardId, id, generation));
      if (!strokes) continue;
      const entry = { index, strokes };
      const bytes = overhead + Buffer.byteLength(JSON.stringify(entry));
      if (bytes > Math.min(room, frameRoom)) continue;
      stickySketches.push(entry);
      room -= bytes;
      frameRoom -= bytes;
      frame.bytes += bytes;
    }
    if (stickySketches.length) frame.preview.stickySketches = stickySketches;
  }
  return room;
}

const frameTableFormatsBytes = Buffer.byteLength(',"tableTextFormats":[]');

export function attachSyncedFrameTableFormats(sources, room, readCells) {
  let omitted = false;
  for (const { boardId, frame } of sources) {
    const tableTextFormats = [];
    for (const [index, item] of frame.preview.objects.entries()) {
      if (item.type !== 'table') continue;
      const { id, generation } = frame.nodes[index];
      const cells = readCells(boardId, id, generation, item.text);
      if (!cells?.length) continue;
      const entry = { index, cells };
      const overhead = tableTextFormats.length ? 1 : frameTableFormatsBytes;
      const bytes = overhead + Buffer.byteLength(JSON.stringify(entry));
      if (bytes > Math.min(room, syncedFrameLimits.perFrameBytes - frame.bytes)) {
        omitted = true;
        continue;
      }
      tableTextFormats.push(entry);
      room -= bytes;
      frame.bytes += bytes;
    }
    if (tableTextFormats.length) frame.preview.tableTextFormats = tableTextFormats;
  }
  return { room, omitted };
}

export function attachSyncedScalarTableFormats(sources, room, readCells) {
  let omitted = false;
  for (const { body, boardId, objectId, generation } of sources) {
    if (body.content.type !== 'table') continue;
    const cells = readCells(boardId, objectId, generation, body.content.text);
    if (!cells?.length) continue;
    const bytes = frameTableFormatsBytes + Buffer.byteLength(JSON.stringify(cells)) - 2;
    if (bytes > Math.min(room, syncedFrameLimits.perFrameBytes)) {
      omitted = true;
      continue;
    }
    body.content.tableTextFormats = cells;
    room -= bytes;
  }
  return { room, omitted };
}

const scalarSketchBytes = Buffer.byteLength(',"stickySketch":');

export function attachSyncedScalarSketches(sources, room, readPayload) {
  for (const { body, boardId, objectId, generation } of sources) {
    if (room <= scalarSketchBytes) break;
    const strokes = readSyncedSketch(readPayload(boardId, objectId, generation));
    if (!strokes) continue;
    const bytes = scalarSketchBytes + Buffer.byteLength(JSON.stringify(strokes));
    if (bytes > room) continue;
    body.content.stickySketch = strokes;
    room -= bytes;
  }
}

export function syncedCopyNavigationCursor(params) {
  if (!params.size) return { afterBoardId: null, afterObjectId: null };
  const token = params.get('cursor');
  if (params.size !== 1 || !token || token.length > 512 || !/^[a-z0-9_-]+$/iu.test(token)) throw invalid('Curseur des copies liées invalide.');
  try {
    const bytes = Buffer.from(token, 'base64url');
    const pair = JSON.parse(bytes.toString('utf8'));
    if (!Array.isArray(pair) || pair.length !== 2 || bytes.toString('base64url') !== token) throw invalid('Curseur des copies liées invalide.');
    return { afterBoardId: identifier(pair[0]), afterObjectId: identifier(pair[1]) };
  } catch (error) {
    if (error instanceof RequestError) throw error;
    if (error instanceof SyntaxError) throw invalid('Curseur des copies liées invalide.');
    throw error;
  }
}

/** Objets d’une zone lus en une demande : la limite de poids arrête souvent la lecture avant la fin. */
const payloadBatch = 200;

const activeTargets = `
  FROM board_synced_copies copy
  JOIN board_objects target ON target.board_id = copy.board_id AND target.id = copy.id
    AND target.created_revision = copy.revision AND target.deleted = 0
`;

export function createBoardSyncedCopies(db) {
  const receipt = db.prepare(`SELECT id, revision, actor_id AS actorId, digest
    FROM board_synced_copies WHERE board_id = ? AND id = ?`);
  const tableEditReceipt = db.prepare(`SELECT revision, digest FROM board_synced_table_edit_receipts
    WHERE actor_id = ? AND request_id = ?`);
  const saveTableEditReceipt = db.prepare(`INSERT INTO board_synced_table_edit_receipts
    (actor_id, request_id, board_id, copy_id, digest, revision) VALUES (?, ?, ?, ?, ?, ?)`);
  const count = db.prepare(`SELECT count(*) AS count ${activeTargets} WHERE copy.board_id = ?`);
  const hasActive = db.prepare(`SELECT 1 ${activeTargets} WHERE copy.board_id = ? LIMIT 1`);
  const links = db.prepare('SELECT id, revision FROM board_synced_copies WHERE board_id = ?');
  const match = db.prepare(`SELECT 1 ${activeTargets} WHERE copy.board_id = ? AND copy.id = ? AND copy.revision = ?`);
  // Une copie liée vit souvent dans un autre tableau : s’il n’y en a aucune, l’écriture n’a pas à les attendre tous.
  const copied = db.prepare('SELECT 1 FROM board_synced_copies WHERE source_board_id = ? AND source_object_id = ? AND source_generation = ? LIMIT 1');
  const activeOrigin = db.prepare(`SELECT 1 ${activeTargets}
    WHERE copy.source_board_id = ? AND copy.source_object_id = ? AND copy.source_generation = ? LIMIT 1`);
  const insert = db.prepare(`INSERT INTO board_synced_copies
    (board_id, id, revision, source_board_id, source_object_id, source_generation, organization_id, personal_owner_id, actor_id, digest)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  // Un tableau personnel qui entre dans une organisation garde ses copies liées internes ; celles d’autres tableaux s’arrêtent.
  const adopt = db.prepare(`UPDATE board_synced_copies SET organization_id = ?, personal_owner_id = NULL
    WHERE board_id = ? AND source_board_id = board_id AND personal_owner_id IS NOT NULL`);
  const follow = db.prepare('UPDATE board_synced_copies SET organization_id = ? WHERE board_id = ? AND source_board_id = board_id AND organization_id IS NOT NULL');
  const outerCount = db.prepare(`SELECT count(*) AS count ${activeTargets}
    WHERE (copy.board_id = @boardId OR copy.source_board_id = @boardId) AND copy.board_id <> copy.source_board_id`);
  const activeRows = db.prepare(`SELECT copy.id, copy.source_board_id AS sourceBoardId, copy.source_object_id AS sourceObjectId,
      copy.source_generation AS sourceGeneration, copy.organization_id AS organizationId, copy.personal_owner_id AS personalOwnerId,
      original.id IS NOT NULL AS sourceAvailable, material.revision AS sourceVersion, copy.revision AS targetGeneration
    ${activeTargets}
    LEFT JOIN board_objects original ON original.board_id = copy.source_board_id AND original.id = copy.source_object_id
      AND original.created_revision = copy.source_generation AND original.deleted = 0
      AND EXISTS (SELECT 1 FROM board_members member WHERE member.board_id = copy.source_board_id AND member.user_id = @userId)
    LEFT JOIN board_synced_copy_source_versions material ON material.board_id = original.board_id AND material.id = original.id
      AND material.generation = original.created_revision
    WHERE copy.board_id = @boardId ORDER BY copy.revision, copy.id`);
  const sources = db.prepare('SELECT DISTINCT source_board_id FROM board_synced_copies WHERE board_id = ? AND source_board_id <> board_id');
  const relatedBoards = db.prepare(`WITH changedOrigins AS (
    SELECT copy.source_board_id, copy.source_object_id, copy.source_generation ${activeTargets}
      WHERE copy.board_id = @changedBoardId
  ), related AS (
    SELECT copy.board_id AS boardId ${activeTargets} WHERE copy.source_board_id = @changedBoardId
    UNION
    SELECT source_board_id FROM changedOrigins
    UNION
    SELECT copy.board_id ${activeTargets} JOIN changedOrigins original
      ON copy.source_board_id = original.source_board_id AND copy.source_object_id = original.source_object_id
      AND copy.source_generation = original.source_generation
  )
  SELECT boardId FROM related WHERE boardId <> @changedBoardId AND boardId IN (SELECT value FROM json_each(@activeBoards))`);
  const visibleSourcePayload = db.prepare(`SELECT json_remove(payload, '$.url') AS payload FROM board_objects
    WHERE board_id = ? AND id = ? AND created_revision = ? AND deleted = 0`);
  const visibleSourcePayloads = db.prepare(`SELECT id, created_revision AS generation, json_remove(payload, '$.url') AS payload FROM board_objects
    WHERE board_id = ? AND id IN (SELECT value FROM json_each(?)) AND deleted = 0`);
  const origin = db.prepare(`SELECT copy.source_board_id AS boardId, copy.source_object_id AS objectId,
      copy.source_generation AS generation, copy.organization_id AS organizationId, copy.personal_owner_id AS personalOwnerId
    ${activeTargets} WHERE copy.board_id = ? AND copy.id = ? AND copy.revision = ?`);
  const source = db.prepare('SELECT source_board_id AS boardId FROM board_synced_copies WHERE board_id = ? AND id = ?');
  const visibleCopies = db.prepare(`SELECT copy.board_id AS boardId, b.name AS boardName, copy.id AS objectId
    ${activeTargets}
    JOIN boards b ON b.id = copy.board_id AND b.archived = 0
    JOIN board_members member ON member.board_id = b.id AND member.user_id = @userId
    LEFT JOIN organization_boards placement ON placement.board_id = b.id
    WHERE copy.source_board_id = @sourceBoardId AND copy.source_object_id = @sourceObjectId AND copy.source_generation = @generation
      AND copy.organization_id IS @organizationId AND copy.personal_owner_id IS @personalOwnerId
      AND placement.organization_id IS @organizationId AND (@personalOwnerId IS NULL OR b.owner_id = @personalOwnerId)
      AND (@afterBoardId IS NULL OR (copy.board_id, copy.id) > (@afterBoardId, @afterObjectId))
    ORDER BY copy.board_id, copy.id LIMIT 51`);
  const moveTarget = db.prepare('UPDATE board_synced_copies SET revision = ? WHERE board_id = ? AND id = ? AND revision = ?');
  const moveSource = db.prepare(`UPDATE board_synced_copies SET source_generation = ?
    WHERE source_board_id = ? AND source_object_id = ? AND source_generation = ?`);
  const watchSource = db.prepare(`INSERT INTO board_synced_copy_source_versions (board_id, id, generation, revision) VALUES (?, ?, ?, 1) ON CONFLICT DO NOTHING`);
  return {
    /**
     * Une copie, ou son original, vient d’être remise à l’identique après sa suppression : le lien suit sa nouvelle création. Il ne rouvre
     * rien : chaque lecture vérifie encore les droits sur les deux tableaux, leur espace et la réplication.
     */
    rejoin(boardId, id, former, generation) {
      if (count.get(boardId).count < maximumSyncedCopies) moveTarget.run(generation, boardId, id, former);
    },
    rejoinSource(boardId, { id, type }, former, generation) {
      moveSource.run(generation, boardId, id, former);
      if (scalarSourceTypes.includes(type)) watchSource.run(boardId, id, generation);
    },
    find(boardId, id) { return receipt.get(boardId, id); },
    tableEditReceipt(userId, id) { return tableEditReceipt.get(userId, id); },
    recordTableEdit(userId, id, boardId, copyId, digest, revision) {
      if (!db.isTransaction) throw new Error('Une édition de grille liée exige une transaction SQLite.');
      saveTableEditReceipt.run(userId, id, boardId, copyId, digest, revision);
    },
    adoptByOrganization(boardId, organizationId) { adopt.run(organizationId, boardId); },
    /** D’un espace à l’autre : seules les copies internes au tableau suivent. Les autres gardent leur ancien espace, et s’arrêtent. */
    followOrganization(boardId, organizationId) { follow.run(organizationId, boardId); },
    outerCount(boardId) { return outerCount.get({ boardId }).count; },
    activeCount(boardId) { return count.get(boardId).count; },
    has(boardId) { return hasActive.get(boardId) !== undefined; },
    /** Copies liées du tableau, identifiant → création : un objet présent en est une si la sienne est la même. */
    links: boardId => new Map(links.all(boardId).map(({ id, revision }) => [id, revision])),
    isLinked(boardId, id, generation) { return match.get(boardId, id, generation) !== undefined; },
    isActiveOrigin(boardId, id, generation) { return copied.get(boardId, id, generation) !== undefined && activeOrigin.get(boardId, id, generation) !== undefined; },
    add({ boardId, id, revision, sourceBoardId, sourceObjectId, sourceGeneration, organizationId = null, personalOwnerId = null, actorId, digest }) {
      if (!db.isTransaction) throw new Error('Une copie liée exige une transaction SQLite.');
      insert.run(boardId, id, revision, sourceBoardId, sourceObjectId, sourceGeneration, organizationId, personalOwnerId, actorId, digest);
    },
    rows(boardId, userId) { return activeRows.all({ boardId, userId }); },
    sources(boardId) { return sources.all(boardId).map(row => row.source_board_id); },
    relatedBoards(changedBoardId, activeBoards) { return relatedBoards.all({ changedBoardId, activeBoards: JSON.stringify(activeBoards) }); },
    sourcePayload(boardId, id, generation) { return visibleSourcePayload.get(boardId, id, generation)?.payload; },
    /** Pour les objets d’une zone, les contenus se lisent par paquets : `read(objet)`, dans l’ordre voulu. */
    sourcePayloads(boardId, children) {
      const found = new Map();
      let next = 0;
      return child => {
        while (!found.has(child.id) && next < children.length) {
          const asked = children.slice(next, next += payloadBatch);
          for (const { id } of asked) found.set(id, undefined);
          for (const row of visibleSourcePayloads.all(boardId, JSON.stringify(asked.map(({ id }) => id)))) found.set(row.id, row);
        }
        const row = found.get(child.id);
        return row?.generation === child.generation ? row.payload : undefined;
      };
    },
    sourceOf(boardId, id) { return source.get(boardId, id)?.boardId; },
    origin(boardId, id, generation) { return origin.get(boardId, id, generation); },
    navigation(input) {
      const copies = visibleCopies.all(input);
      const hasNext = copies.length > 50;
      if (hasNext) copies.pop();
      const last = copies.at(-1);
      const nextCursor = hasNext ? Buffer.from(JSON.stringify([last.boardId, last.objectId]), 'utf8').toString('base64url') : null;
      return { copies, nextCursor };
    },
  };
}
