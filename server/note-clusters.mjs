import { sealedName } from './former-name.mjs';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { maximumClusterNotes } from './note-cluster-layout.mjs';
import { identifier, invalid, operationInput, RequestError, requireRecord, requiredText, signature } from './validation.mjs';
import { phrase } from './phrase.mjs';
import { signedBy } from './process-keys.mjs';

const previewLifetime = 5 * 60 * 1000;
const receiptLimit = 256;
const receiptStateLimit = 65_536;
const tokenPattern = /^(\d{13})\.([A-Za-z0-9_-]{43})$/u;
export const noteClusterBodyLimit = 32 * 1024;

const receiptModes = {
  manual: { table: 'board_note_cluster_receipts', domain: 'note-cluster' },
  color: { table: 'board_note_color_cluster_receipts', domain: 'note-color-cluster' },
  tags: { table: 'board_note_tag_cluster_receipts', domain: 'note-tag-cluster' },
  authors: { table: 'board_note_author_cluster_receipts', domain: 'note-author-cluster' },
  keywords: { table: 'board_note_keyword_cluster_receipts', domain: 'note-keyword-cluster' },
  // Même table, sans changer le schéma ; le domaine sépare les demandes, et `requireThemes` les reçus.
  themes: { table: 'board_note_keyword_cluster_receipts', domain: 'note-theme-cluster' },
};

const receiptSchema = table => `
  CREATE TABLE IF NOT EXISTS ${table} (
    ordinal INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    request_digest TEXT NOT NULL CHECK(length(request_digest) = 64),
    state TEXT NOT NULL CHECK(octet_length(state) <= ${receiptStateLimit} AND json_valid(state)),
    UNIQUE(board_id, actor_id, request_id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS ${table}_by_board ON ${table}(board_id, ordinal DESC);
`;
export const noteClusterSchema = [...new Set(Object.values(receiptModes).map(({ table }) => table))].map(receiptSchema).join('');

export const noteClusterChanged = () => new RequestError(409, 'note_cluster_changed', 'Les post-it ou leur zone ont changé. Vérifiez de nouveau la sélection.');
const requestChanged = () => new RequestError(409, 'note_cluster_request_changed', 'Cette tentative désigne un autre regroupement.');

export function noteClusterLayoutDigest(anchors) {
  return createHash('sha256').update(signature(anchors)).digest('hex');
}

export function clusterAnchors(selection, placements = []) {
  const positions = new Map(placements.map(({ id, x, y, parentId }) => [id, { x, y, parentId }]));
  return selection.map(({ anchor }) => ({ ...anchor, ...positions.get(anchor.id) }));
}

export function clusterPositionOperations(selection, placements) {
  const anchors = new Map(selection.map(({ anchor }) => [anchor.id, anchor]));
  return placements.map(({ id, x, y, parentId }) => {
    const current = anchors.get(id);
    return operationInput({ id: randomUUID(), kind: 'update', objectId: id, patch: { x, y, frameParentId: parentId },
      expectedFrameLayout: { x: current.x, y: current.y, parentId: current.parentId } });
  });
}

export function clusterCommits(operations, userId, firstRevision) {
  return operations.map(({ expectedFrameLayout, expectedCreatedRevision, ...op }, index) => ({ op, userId, revision: firstRevision + index }));
}

function encodeReceipt(state, mode) {
  // Always compact parent areas. Their branch digest cannot match an older server's root-only layout.
  if (!state.parentArea) {
    const serialized = JSON.stringify(state);
    if (mode !== 'manual' || Buffer.byteLength(serialized) <= receiptStateLimit) return serialized;
  }
  const { notes, ...rest } = state;
  const noteIds = notes.map(({ id }) => id);
  // Older servers can replay this receipt. Their full layout comparison rejects history safely.
  return JSON.stringify({ ...rest, notes: [{ id: noteIds[0] }], noteIds, layoutDigest: noteClusterLayoutDigest(notes) });
}

export function noteClusterInput(value, action, mode = 'manual') {
  const body = requireRecord(value);
  const commonKeys = ['draftScope', 'requestId'];
  const groupingFields = { manual: ['title'], color: ['titles'], tags: [], authors: ['publishNames'], keywords: [], themes: ['groups'] }[mode];
  const keys = action === 'history' ? [...commonKeys, 'previousRequestId', 'direction'] :
    [...commonKeys, 'noteIds', ...groupingFields, ...(action === 'apply' ? ['previewToken'] : [])];
  const parentArea = mode === 'manual' && action !== 'history' && body.parentArea === true;
  if (parentArea) keys.push('parentArea');
  const addToOutline = parentArea && body.addToOutline === true;
  if (addToOutline) keys.push('addToOutline');
  if (Object.keys(body).length !== keys.length || keys.some(key => !Object.hasOwn(body, key))) {
    throw invalid('Paramètres de regroupement de post-it invalides.');
  }
  const draftScope = identifier(body.draftScope);
  const requestId = identifier(body.requestId);
  if (action === 'history') {
    if (body.direction !== 'undo' && body.direction !== 'redo') throw invalid('Action d’historique invalide.');
    const previousRequestId = identifier(body.previousRequestId);
    if (previousRequestId === requestId) throw invalid('Utilisez un identifiant pour cette nouvelle action.');
    return { draftScope, requestId, previousRequestId, direction: body.direction };
  }
  if (!Array.isArray(body.noteIds) || body.noteIds.length < 2 || body.noteIds.length > maximumClusterNotes) {
    throw invalid(phrase('Sélectionnez entre 2 et {max} post-it.', { max: maximumClusterNotes }));
  }
  const noteIds = Array.from(body.noteIds, identifier);
  if (new Set(noteIds).size !== noteIds.length || noteIds.includes(requestId)) throw invalid('Les identifiants de la sélection doivent être distincts.');
  const normalized = { draftScope, requestId, noteIds };
  if (parentArea) normalized.parentArea = true;
  if (addToOutline) normalized.addToOutline = true;
  if (mode === 'manual') normalized.title = requiredText(body.title, 'Le titre de la zone', 120);
  if (mode === 'color') normalized.titles = colorTitlesInput(body.titles);
  if (mode === 'authors') {
    if (typeof body.publishNames !== 'boolean') throw invalid('Indiquez si les noms doivent être inscrits dans les titres.');
    normalized.publishNames = body.publishNames;
  }
  if (mode === 'themes') normalized.groups = themeGroupsInput(body.groups, noteIds);
  if (action === 'preview') return normalized;
  if (typeof body.previewToken !== 'string' || !tokenPattern.test(body.previewToken)) throw noteClusterChanged();
  return { ...normalized, previewToken: body.previewToken };
}

/** Le tri que la personne vient d’accepter : chaque note dans un groupe et un seul, sous un titre qu’elle a pu corriger. */
function themeGroupsInput(value, noteIds) {
  const wrong = () => invalid('Chaque post-it doit figurer dans un groupe, et un seul.');
  if (!Array.isArray(value) || value.length < 1 || value.length > 13) throw wrong();
  const left = new Set(noteIds);
  const groups = value.map(candidate => {
    const group = requireRecord(candidate);
    if (Object.keys(group).length !== 2 || !Array.isArray(group.noteIds) || !group.noteIds.length) throw wrong();
    for (const id of group.noteIds) if (!left.delete(id)) throw wrong();
    return { title: requiredText(group.title, 'Le titre du groupe', 120), noteIds: [...group.noteIds] };
  });
  if (left.size) throw wrong();
  return groups;
}

function colorTitlesInput(value) {
  if (value === null) return null;
  const invalidTitles = () => invalid('Indiquez un titre pour chacune des couleurs de la sélection.');
  if (!Array.isArray(value) || value.length < 2 || value.length > 8) throw invalidTitles();
  const entries = new Map();
  for (const candidate of value) {
    const entry = requireRecord(candidate);
    if (Object.keys(entry).length !== 2 || !Object.hasOwn(entry, 'color') || !Object.hasOwn(entry, 'title') || typeof entry.color !== 'string'
      || !/^(?:#[0-9a-f]{6}(?:[0-9a-f]{2})?|imported-[0-9a-f]{64})$/u.test(entry.color) || entries.has(entry.color)) throw invalidTitles();
    entries.set(entry.color, requiredText(entry.title, 'Le titre de la zone', 120));
  }
  return [...entries.keys()].sort().map(color => ({ color, title: entries.get(color) }));
}

export function createNoteClusterReceipts(db, mode = 'manual', key = randomBytes(32)) {
  const { table, domain } = receiptModes[mode];
  const read = db.prepare(`SELECT request_digest, state FROM ${table}
    WHERE board_id = ? AND actor_id = ? AND request_id = ?`);
  const insert = db.prepare(`INSERT INTO ${table} (board_id, actor_id, request_id, request_digest, state)
    VALUES (?, ?, ?, ?, ?)`);
  const trim = db.prepare(`DELETE /* board ?0 ?1 */ FROM ${table} WHERE board_id = ? AND ordinal < (
    SELECT ordinal FROM ${table} WHERE board_id = ? ORDER BY ordinal DESC LIMIT 1 OFFSET ${receiptLimit - 1}
  )`);

  function sign(expires, binding, secret = key) {
    return createHmac('sha256', secret).update(`canevif:${domain}:preview:v1\0`)
      .update(JSON.stringify([expires, binding])).digest('base64url');
  }

  function digest(action, input) {
    return createHash('sha256').update(`${sealedName}:${domain}:action:v1\0`).update(signature([action, input])).digest('hex');
  }

  return {
    issue(time, binding) {
      const expires = time + previewLifetime;
      return `${expires}.${sign(expires, binding)}`;
    },
    verify(time, token, binding) {
      const parsed = tokenPattern.exec(token);
      if (!parsed) throw noteClusterChanged();
      const expires = Number(parsed[1]);
      if (expires <= time || expires > time + previewLifetime ||
        !signedBy(key, secret => timingSafeEqual(Buffer.from(parsed[2]), Buffer.from(sign(expires, binding, secret))))) throw noteClusterChanged();
    },
    previous(boardId, actorId, requestId, draftScope) {
      const row = read.get(boardId, actorId, requestId);
      if (!row) throw noteClusterChanged();
      const state = JSON.parse(row.state);
      if (state.draftScope !== draftScope || (mode === 'themes') !== Boolean(state.options?.groups)) throw noteClusterChanged();
      return state;
    },
    replay(boardId, actorId, action, input) {
      const row = read.get(boardId, actorId, input.requestId);
      if (!row) return undefined;
      if (row.request_digest !== digest(action, input)) throw requestChanged();
      return JSON.parse(row.state).receipt;
    },
    record(boardId, actorId, action, input, state) {
      insert.run(boardId, actorId, input.requestId, digest(action, input), encodeReceipt(state, mode));
      trim.run(boardId, boardId);
    },
  };
}
