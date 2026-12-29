import { createHash, randomUUID } from 'node:crypto';
import { boardDocumentLimits, decodeBoardDocument, encodeBoardDocument } from './board-document.mjs';
import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';

export const documentSuggestionBodyLimit = 32 * 1024;
const maxDocumentPending = 32;
const maxBoardPending = 256;
const maxProposalsPerHour = 60;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu;
const blockIdPattern = /^[A-Za-z0-9_-]{1,64}$/u;

export const documentSuggestionsSchema = `
  CREATE TABLE IF NOT EXISTS board_document_suggestions (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    id TEXT NOT NULL,
    generation INTEGER NOT NULL,
    author_id TEXT NOT NULL REFERENCES users(id),
    author_scope TEXT NOT NULL REFERENCES board_draft_scopes(draft_scope) ON DELETE CASCADE,
    proposal_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    block_id TEXT,
    block_kind TEXT,
    before_text TEXT,
    after_text TEXT,
    status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn', 'stale')),
    decision_hash TEXT,
    revision INTEGER,
    PRIMARY KEY (board_id, object_id, id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE,
    CHECK ((block_id IS NULL) = (block_kind IS NULL)),
    CHECK ((status = 'pending') = (before_text IS NOT NULL AND after_text IS NOT NULL)),
    CHECK (status = 'pending' OR (before_text IS NULL AND after_text IS NULL AND block_id IS NULL)),
    CHECK (status IN ('pending', 'stale') OR decision_hash IS NOT NULL),
    CHECK ((status = 'accepted') = (revision IS NOT NULL))
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_document_suggestions_pending
    ON board_document_suggestions(board_id, object_id, created_at, id) WHERE status = 'pending';
  CREATE INDEX IF NOT EXISTS board_document_suggestions_author
    ON board_document_suggestions(author_scope, created_at);
  CREATE TRIGGER IF NOT EXISTS board_document_suggestions_clear AFTER UPDATE OF deleted, created_revision ON board_objects
  WHEN (OLD.deleted = 0 AND NEW.deleted = 1) OR OLD.created_revision <> NEW.created_revision BEGIN
    DELETE FROM board_document_suggestions WHERE board_id = NEW.board_id AND object_id = NEW.id;
  END;
`;

function textInput(value, limit) {
  if (typeof value !== 'string' || value.length > limit || !value.isWellFormed()) {
    throw invalid('Le texte de la suggestion est invalide.');
  }
  return value;
}

export function documentSuggestionInput(raw) {
  const input = requireRecord(raw);
  const { action, id, draftScope, generation } = input;
  if (typeof id !== 'string' || !uuid.test(id) || !Number.isSafeInteger(generation)) {
    throw invalid('Identifiant ou génération de suggestion invalide.');
  }
  const common = { action, id: id.toLowerCase(), draftScope: identifier(draftScope), generation };
  if (action === 'propose' && Object.keys(input).length === 7) {
    const target = requireRecord(input.target);
    const title = target.kind === 'title' && Object.keys(target).length === 1;
    const block = target.kind === 'block' && Object.keys(target).length === 2
      && typeof target.blockId === 'string' && blockIdPattern.test(target.blockId);
    if (!title && !block) throw invalid('Cible de suggestion invalide.');
    const limit = title ? boardDocumentLimits.title : boardDocumentLimits.block;
    const expectedText = textInput(input.expectedText, limit);
    const text = textInput(input.text, limit).replace(/\r\n?/gu, '\n');
    if (text === expectedText) throw invalid('Proposez une modification du texte.');
    return { ...common, target: title ? { kind: 'title' } : { kind: 'block', blockId: target.blockId }, expectedText, text };
  }
  if (['accept', 'reject', 'withdraw'].includes(action) && Object.keys(input).length === 4) return common;
  throw invalid('Action de suggestion invalide.');
}

function targetOf(row) {
  return row.block_id === null ? { kind: 'title' } : { kind: 'block', blockId: row.block_id };
}

function currentField(document, target) {
  if (target.kind === 'title') return { text: document.title, kind: null };
  return document.blocks.find(({ id }) => id === target.blockId);
}

function matchesField(document, row) {
  const field = currentField(document, targetOf(row));
  return field?.text === row.before_text && field.kind === row.block_kind;
}

function replaceText(document, target, text) {
  try {
    return encodeBoardDocument(target.kind === 'title'
      ? { ...document, title: text }
      : { ...document, blocks: document.blocks.map(block => block.id === target.blockId ? { ...block, text } : block) });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new RequestError(409, 'document_suggestion_limit', 'Le document dépasse la taille disponible pour appliquer ce texte.');
  }
}

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const changedText = () => new RequestError(409, 'document_suggestion_changed', 'Le texte de référence a changé. Proposez la modification sur le document actuel.');

function unlocked(object) {
  if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
}

function result(id, status, changed, revision = null, commits = []) {
  return { receipt: { id, status, ...(revision !== null && { revision }) }, changed, commits };
}

export function createDocumentSuggestions(db, { transaction, requireWriteBoard, readBoardObject, writeDocument, requireOpenWriting, now = Date.now }) {
  const find = db.prepare(`SELECT * FROM board_document_suggestions WHERE board_id = ? AND object_id = ? AND id = ?`);
  const pending = db.prepare(`SELECT s.*, u.name AS author_name FROM board_document_suggestions s JOIN users u ON u.id = s.author_id
    WHERE s.board_id = ? AND s.object_id = ? AND s.status = 'pending' ORDER BY s.created_at, s.id LIMIT ${maxDocumentPending}`);
  const counts = db.prepare(`SELECT count(*) AS board_count, count(*) FILTER (WHERE object_id = ?) AS document_count
    FROM board_document_suggestions WHERE board_id = ? AND status = 'pending'`);
  const recent = db.prepare(`SELECT count(*) AS count FROM board_document_suggestions WHERE author_scope = ? AND created_at >= ?`);
  const insert = db.prepare(`INSERT INTO board_document_suggestions
    (board_id, object_id, id, generation, author_id, author_scope, proposal_hash, created_at, status, block_id, block_kind, before_text, after_text)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const decide = db.prepare(`UPDATE board_document_suggestions SET status = ?, decision_hash = ?, revision = ?,
    block_id = NULL, block_kind = NULL, before_text = NULL, after_text = NULL
    WHERE board_id = ? AND object_id = ? AND id = ? AND status = 'pending'`);

  function currentDocument(boardId, objectId) {
    const row = readBoardObject(boardId, objectId);
    const object = row && !row.deleted ? JSON.parse(row.payload) : null;
    if (object?.type !== 'document') throw new RequestError(404, 'document_not_found', 'Document introuvable.');
    const document = decodeBoardDocument(object.text);
    if (!document) throw new RequestError(409, 'document_unreadable', 'Ce document ne peut pas être lu.');
    return { generation: row.created_revision, object, document };
  }

  function propose(boardId, userId, objectId, current, input, previous) {
    const { id, draftScope, generation, target, expectedText, text } = input;
    const hash = digest([generation, target, expectedText, text]);
    if (previous) {
      if (previous.author_id !== userId || previous.author_scope !== draftScope || previous.proposal_hash !== hash) {
        throw new RequestError(409, 'document_suggestion_request_changed', 'Cet identifiant est déjà associé à une autre suggestion.');
      }
      if (previous.status === 'stale') throw changedText();
      return result(id, previous.status, false, previous.revision);
    }
    requireOpenWriting(boardId);
    unlocked(current.object);
    const createdAt = now();
    if (recent.get(draftScope, createdAt - 3_600_000).count >= maxProposalsPerHour) {
      throw new RequestError(429, 'document_suggestion_rate', 'Attendez avant de proposer une autre modification.');
    }
    const field = currentField(current.document, target);
    if (field?.text !== expectedText) {
      insert.run(boardId, objectId, id, generation, userId, draftScope, hash, createdAt, 'stale', null, null, null, null);
      return { conflict: changedText(), changed: false, commits: [] };
    }
    const { board_count, document_count } = counts.get(objectId, boardId);
    if (board_count >= maxBoardPending || document_count >= maxDocumentPending) {
      throw new RequestError(409, 'document_suggestion_limit', 'Traitez des suggestions en attente avant d’en ajouter.');
    }
    replaceText(current.document, target, text);
    insert.run(boardId, objectId, id, generation, userId, draftScope, hash, createdAt, 'pending',
      target.blockId ?? null, field.kind, expectedText, text);
    return result(id, 'pending', true);
  }

  function resolve(board, userId, objectId, current, input, previous) {
    const { action, id, draftScope } = input;
    if (!previous) throw new RequestError(404, 'document_suggestion_not_found', 'Suggestion introuvable.');
    if (action === 'withdraw' && previous.author_id !== userId) {
      throw new RequestError(403, 'forbidden', 'Seul l’auteur peut retirer cette suggestion.');
    }
    const hash = digest([action, userId, draftScope]);
    if (previous.status !== 'pending') {
      if (previous.status === 'stale') throw changedText();
      if (previous.decision_hash === hash) return result(id, previous.status, false, previous.revision);
      throw new RequestError(409, 'document_suggestion_decided', 'Cette suggestion a déjà été traitée.');
    }
    if (action !== 'accept') {
      const status = action === 'reject' ? 'rejected' : 'withdrawn';
      decide.run(status, hash, null, board.id, objectId, id);
      return result(id, status, true);
    }
    unlocked(current.object);
    if (!matchesField(current.document, previous)) {
      decide.run('stale', hash, null, board.id, objectId, id);
      return { conflict: changedText(), changed: true, commits: [] };
    }
    const text = replaceText(current.document, targetOf(previous), previous.after_text);
    const op = { id: randomUUID(), kind: 'update', objectId, patch: { text } };
    const revision = writeDocument(board, userId, { ...op, expectedText: current.object.text });
    decide.run('accepted', hash, revision, board.id, objectId, id);
    return result(id, 'accepted', true, revision, [{ op, revision, userId }]);
  }

  return {
    pendingCount: (boardId, objectId) => counts.get(objectId, boardId).document_count,
    read(boardId, userId, objectId, draftScope, principal) {
      return transaction(() => {
        requireWriteBoard(boardId, userId, draftScope, principal);
        const { generation, document } = currentDocument(boardId, objectId);
        const suggestions = pending.all(boardId, objectId).map(row => ({
          id: row.id, target: targetOf(row), before: row.before_text, after: row.after_text,
          authorId: row.author_id, authorName: row.author_name, createdAt: row.created_at, stale: !matchesField(document, row),
        }));
        return { generation, suggestions };
      }, 'DEFERRED');
    },
    change(boardId, userId, objectId, input, principal) {
      return transaction(() => {
        const board = requireWriteBoard(boardId, userId, input.draftScope, principal);
        const current = currentDocument(boardId, objectId);
        if (current.generation !== input.generation) {
          throw new RequestError(409, 'document_generation_changed', 'Ce document a été remplacé. Rouvrez-le avant de continuer.');
        }
        const previous = find.get(boardId, objectId, input.id);
        return input.action === 'propose'
          ? propose(boardId, userId, objectId, current, input, previous)
          : resolve(board, userId, objectId, current, input, previous);
      });
    },
  };
}
