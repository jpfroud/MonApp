import { organizationSsoBoardVisibility } from './organization-sso-gate.mjs';
import { boardChartText, decodeBoardChart } from './board-chart.mjs';
import { boardDocumentText, decodeBoardDocument } from './board-document.mjs';
import { invalid, requiredText, RequestError } from './validation.mjs';

const schemaVersion = 7;
const resultLimit = 30;
const termLimit = 8;
const termPattern = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu;
const visibleTextObjects = new Set(['sticky', 'rect', 'ellipse', 'text', 'code', 'document', 'chart', 'frame', 'card', 'table', 'line', 'arrow', 'connector']);
const tablePrefix = 'monapp-table/1\n';
const burstSize = 20;
const windowMs = 10_000;
const maxSearchers = 8_192;
const objectIndexBatchBytes = 256 * 1024;
const objectIndexBatchRows = 512;

const normalizedDocumentText = value => value?.trim().normalize('NFC');

export const librarySearchSchema = `
  CREATE TABLE IF NOT EXISTS library_search_state (
    id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS library_search_documents (
    document_id INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id),
    kind TEXT NOT NULL CHECK (kind IN ('board', 'object', 'comment')),
    source_id TEXT NOT NULL,
    UNIQUE (board_id, kind, source_id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS library_search_documents_first_by_board
    ON library_search_documents(board_id, document_id);
  CREATE TABLE IF NOT EXISTS library_search_object_generations (
    board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version > 0)
  ) STRICT, WITHOUT ROWID;
  CREATE VIRTUAL TABLE IF NOT EXISTS library_search_fts USING fts5(
    body, content='', contentless_delete=1,
    tokenize='unicode61 remove_diacritics 2', prefix='3 4'
  );
`;

function objectText(object) {
  if (object.type === 'image') return typeof object.imageAlt === 'string' ? object.imageAlt : null;
  if (!visibleTextObjects.has(object.type)) return null;
  const text = typeof object.text === 'string' ? object.text : '';
  if (object.type === 'document') {
    const document = decodeBoardDocument(text);
    return document ? boardDocumentText(document) : null;
  }
  if (object.type === 'chart') {
    const chart = decodeBoardChart(text);
    return chart ? boardChartText(chart) : null;
  }
  if (object.type === 'card' && typeof object.cardDescription === 'string' && object.cardDescription) {
    return text ? `${text}\n${object.cardDescription}` : object.cardDescription;
  }
  if (object.type === 'sticky' && Array.isArray(object.tags) && object.tags.length) {
    const labels = object.tags.join(' · ');
    return text ? `${text}\n${labels}` : labels;
  }
  // L’étiquette d’une liaison de carte mentale se range avec le nœud où elle mène.
  if (object.type === 'rect' && object.mindMapBranchLabel) return text ? `${text}\n${object.mindMapBranchLabel.text}` : object.mindMapBranchLabel.text;
  if (!text) return null;
  if (object.type !== 'table' || !text.startsWith(tablePrefix)) return text;
  try {
    const rows = JSON.parse(text.slice(tablePrefix.length));
    if (Array.isArray(rows) && rows.every(row => Array.isArray(row) && row.every(cell => typeof cell === 'string'))) {
      return rows.flat().join(' ');
    }
  } catch {
    // The board displays malformed legacy cells as plain text.
  }
  return text;
}

function searchTerms(query) {
  if (typeof query !== 'string' || query.length > 80) throw invalid('La recherche accepte jusqu’à 80 caractères.');
  const text = requiredText(query, 'La recherche', 80).normalize('NFC');
  const terms = text.match(termPattern) ?? [];
  if (terms.length > termLimit) throw invalid('La recherche accepte jusqu’à huit termes.');
  return terms;
}

function acceptsPrefix(token) {
  return [...token].length >= 3;
}

function matchExpression(terms) {
  return terms.map((term, index) => {
    const prefix = index === terms.length - 1 && acceptsPrefix(term) ? '*' : '';
    return `"${term.replaceAll('"', '""')}"${prefix}`;
  }).join(' AND ');
}

const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function excerpt(text, terms) {
  const content = text.trim().replace(/\s+/gu, ' ');
  const folded = terms.map(fold);
  const last = folded.at(-1);
  let offset = 0;
  for (const match of content.matchAll(termPattern)) {
    const word = fold(match[0]);
    if (folded.includes(word) || (acceptsPrefix(last) && word.startsWith(last))) {
      offset = Math.max(0, match.index - 44);
      break;
    }
  }
  const end = Math.min(content.length, offset + 156);
  const start = offset && /[\uDC00-\uDFFF]/.test(content[offset]) ? offset - 1 : offset;
  const finish = /[\uD800-\uDBFF]/.test(content[end - 1]) ? end - 1 : end;
  return `${start ? '…' : ''}${content.slice(start, finish)}${finish < content.length ? '…' : ''}`;
}

function boardText(name, description) {
  return description ? `${name}\n${description}` : name;
}

function boardExcerpt(name, description, terms) {
  if (!description) return excerpt(name, terms);
  const titleWords = Array.from(name.normalize('NFC').matchAll(termPattern), ([word]) => fold(word));
  const remaining = terms.filter((term, index) => {
    const token = fold(term);
    const prefix = index === terms.length - 1 && acceptsPrefix(term);
    return !titleWords.some(word => word === token || (prefix && word.startsWith(token)));
  });
  return remaining.length ? excerpt(description, remaining) : excerpt(name, terms);
}

export function createLibrarySearch(db, transaction, { ssoScoped = false, charged = false } = {}) {
  const visibleObjects = `SELECT o.board_id, o.payload FROM board_objects o JOIN boards b ON b.id = o.board_id
    WHERE o.deleted = 0 AND b.archived = 0`;
  const visibleComments = `SELECT c.board_id, c.id, c.body FROM comments c JOIN boards b ON b.id = c.board_id
    LEFT JOIN comment_revisions r ON r.comment_id = c.id
    WHERE b.archived = 0 AND c.body <> '' AND r.deleted_at IS NULL`;
  // The earliest document of any active member board bounds the FTS scan, independent of the term or SSO proof.
  // The result joins still enforce access and discard deleted sources before the limit.
  // The account's own documents filter the scan before any join: a common word matches most of a large installation.
  // The unary plus keeps this a filter; as an index constraint it would restart the full-text query once per document.
  const searchQuery = (predicate = '') => `SELECT d.kind, d.board_id, b.name, meta.description, meta.status, d.source_id, o.payload, c.body
      FROM library_search_fts
      JOIN library_search_documents d ON d.document_id = library_search_fts.rowid
      JOIN board_members m ON m.board_id = d.board_id AND m.user_id = :userId
      JOIN boards b ON b.id = d.board_id AND b.archived = 0
      LEFT JOIN board_details meta ON meta.board_id = b.id
      LEFT JOIN board_objects o ON d.kind = 'object' AND o.board_id = d.board_id AND o.id = d.source_id AND o.deleted = 0
      LEFT JOIN comments c ON d.kind = 'comment' AND c.board_id = d.board_id AND c.id = d.source_id AND c.body <> ''
      LEFT JOIN comment_revisions r ON r.comment_id = c.id
      WHERE library_search_fts MATCH ?
        AND library_search_fts.rowid >= (
          SELECT MIN((
            SELECT first_document.document_id FROM library_search_documents first_document
            WHERE first_document.board_id = membership.board_id
            ORDER BY first_document.document_id ASC LIMIT 1
          ))
          FROM board_members membership
          JOIN boards member_board ON member_board.id = membership.board_id AND member_board.archived = 0
          WHERE membership.user_id = :userId
        )
        AND +library_search_fts.rowid IN (
          SELECT own_document.document_id FROM board_members own_membership
          JOIN library_search_documents own_document ON own_document.board_id = own_membership.board_id
          WHERE own_membership.user_id = :userId
        )
        AND (d.kind = 'board' OR o.id IS NOT NULL OR (c.id IS NOT NULL AND r.deleted_at IS NULL))
     ${predicate} ORDER BY library_search_fts.rowid DESC LIMIT ?`;
  const statement = Object.fromEntries(Object.entries({
    version: 'SELECT version FROM library_search_state WHERE id = 1',
    setVersion: 'INSERT INTO library_search_state (id, version) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET version = excluded.version',
    document: 'SELECT document_id FROM library_search_documents WHERE board_id = ? AND kind = ? AND source_id = ?',
    addDocument: 'INSERT INTO library_search_documents (board_id, kind, source_id) VALUES (?, ?, ?)',
    addText: `INSERT INTO library_search_fts (rowid, body)
      SELECT document_id, ? FROM library_search_documents WHERE board_id = ? AND kind = ? AND source_id = ?`,
    addNewObjectDocuments: `INSERT INTO library_search_documents (board_id, kind, source_id)
      SELECT ?, 'object', json_extract(entry.value, '$[0]') FROM json_each(?) entry ORDER BY CAST(entry.key AS INTEGER)`,
    // Scan the bounded JSON batch once, then look up each document by its unique key.
    addNewObjectText: `INSERT INTO library_search_fts (rowid, body)
      SELECT d.document_id, json_extract(entry.value, '$[1]') FROM json_each(?) entry
      CROSS JOIN library_search_documents d ON d.board_id = ? AND d.kind = 'object' AND d.source_id = json_extract(entry.value, '$[0]')
      ORDER BY CAST(entry.key AS INTEGER)`,
    removeDocument: 'DELETE FROM library_search_documents WHERE board_id = ? AND kind = ? AND source_id = ?',
    setText: 'INSERT OR REPLACE INTO library_search_fts (rowid, body) VALUES (?, ?)',
    removeText: 'DELETE FROM library_search_fts WHERE rowid = ?',
    bumpObjectGeneration: `INSERT INTO library_search_object_generations (board_id, version)
      SELECT id, 1 FROM boards WHERE id = ?
      ON CONFLICT (board_id) DO UPDATE SET version = library_search_object_generations.version + 1`,
    advanceObjectGeneration: `INSERT INTO library_search_object_generations (board_id, version) VALUES (?, ?)
      ON CONFLICT (board_id) DO UPDATE SET version = library_search_object_generations.version + excluded.version`,
    removeBoardText: 'DELETE FROM library_search_fts WHERE rowid IN (SELECT document_id FROM library_search_documents WHERE board_id = ?)',
    removeBoardDocuments: 'DELETE FROM library_search_documents WHERE board_id = ?',
    boards: `SELECT b.id, b.name, d.description FROM boards b LEFT JOIN board_details d ON d.board_id = b.id
      WHERE b.archived = 0 ORDER BY b.created_at, b.id`,
    objects: visibleObjects,
    objectsInBoard: `${visibleObjects} AND o.board_id = ?`,
    comments: visibleComments,
    commentsInBoard: `${visibleComments} AND c.board_id = ?`,
    search: searchQuery(),
    ...(ssoScoped && { ssoSearch: searchQuery(` AND ${organizationSsoBoardVisibility('b.id', '?')}`) }),
  }).map(([key, sql]) => [key, db.prepare(sql)]));

  function setDocument(boardId, kind, sourceId, value) {
    const text = normalizedDocumentText(value);
    const existing = statement.document.get(boardId, kind, sourceId);
    if (!text) {
      if (!existing) return false;
      statement.removeText.run(existing.document_id);
      statement.removeDocument.run(boardId, kind, sourceId);
      return true;
    }
    // Aucune de ces écritures n’attend le numéro donné par la base : elles peuvent partir ensemble.
    if (existing) statement.setText.run(existing.document_id, text);
    else {
      statement.addDocument.run(boardId, kind, sourceId);
      statement.addText.run(text, boardId, kind, sourceId);
    }
    return true;
  }

  function indexWrite(write) {
    if (db.isTransaction) write();
    else transaction(write);
  }

  function setObjectDocument(boardId, objectId, text) {
    indexWrite(() => {
      if (setDocument(boardId, 'object', objectId, text)) statement.bumpObjectGeneration.run(boardId);
    });
  }

  function addNewObjects(boardId, objects) {
    if (!db.isTransaction) throw new Error('A new board search index requires a transaction');
    const batch = [];
    let bytes = 2;
    let inserted = 0;
    function flush() {
      if (!batch.length) return;
      const input = `[${batch.join(',')}]`;
      statement.addNewObjectDocuments.run(boardId, input);
      statement.addNewObjectText.run(input, boardId);
      inserted += batch.length;
      batch.length = 0;
      bytes = 2;
    }
    for (const object of objects) {
      const text = normalizedDocumentText(objectText(object));
      if (!text) continue;
      // Keep the original SQLite text bind for code units a JSON extraction may handle differently.
      if (text.includes('\0') || !text.isWellFormed()) {
        flush();
        setObjectDocument(boardId, object.id, text);
        continue;
      }
      const row = JSON.stringify([object.id, text]);
      const rowBytes = Buffer.byteLength(row) + 1;
      if (batch.length === objectIndexBatchRows || bytes + rowBytes > objectIndexBatchBytes) flush();
      if (bytes + rowBytes > objectIndexBatchBytes) {
        // Avoid increasing the JSON bound even for a caller outside the HTTP import limit.
        setObjectDocument(boardId, object.id, text);
      } else {
        batch.push(row);
        bytes += rowBytes;
      }
    }
    flush();
    if (inserted) statement.advanceObjectGeneration.run(boardId, inserted);
  }

  function indexVisibleRecords(objects, comments) {
    for (const { board_id: boardId, payload } of objects) {
      const object = JSON.parse(payload);
      const text = objectText(object);
      if (text !== null) setDocument(boardId, 'object', object.id, text);
    }
    for (const { board_id: boardId, id, body } of comments) setDocument(boardId, 'comment', id, body);
  }

  function clearBoardIndex(boardId) {
    statement.removeBoardText.run(boardId);
    statement.removeBoardDocuments.run(boardId);
  }

  const searchers = new Map();
  function charge(userId) {
    const now = Date.now();
    while (searchers.size) {
      const [id, oldest] = searchers.entries().next().value;
      if (oldest.until > now) break;
      searchers.delete(id);
    }
    const slot = searchers.get(userId);
    if (slot) {
      if (slot.count >= burstSize) throw new RequestError(429, 'rate_limited', 'Patientez avant de relancer la recherche.');
      slot.count++;
      return;
    }
    if (searchers.size >= maxSearchers) throw new RequestError(429, 'rate_limited', 'La recherche est très sollicitée. Réessayez dans un instant.');
    searchers.set(userId, { count: 1, until: now + windowMs });
  }

  return {
    initialize() {
      if (statement.version.get()?.version === schemaVersion) return;
      transaction(() => {
        if (statement.version.get()?.version === schemaVersion) return;
        db.exec("INSERT INTO library_search_fts(library_search_fts) VALUES ('delete-all'); DELETE FROM library_search_documents;");
        for (const { id, name, description } of statement.boards.iterate()) setDocument(id, 'board', id, boardText(name, description));
        indexVisibleRecords(statement.objects.iterate(), statement.comments.iterate());
        statement.setVersion.run(schemaVersion);
      });
    },
    setBoard(boardId, name, description) { setDocument(boardId, 'board', boardId, boardText(name, description)); },
    setObject: (boardId, object) => setObjectDocument(boardId, object.id, objectText(object)),
    addNewObjects,
    removeObject: (boardId, objectId) => setObjectDocument(boardId, objectId, null),
    setComment(boardId, commentId, text) { setDocument(boardId, 'comment', commentId, text); },
    removeBoard(boardId) {
      indexWrite(() => {
        clearBoardIndex(boardId);
        statement.bumpObjectGeneration.run(boardId);
      });
    },
    restoreBoard(boardId, name, description) {
      indexWrite(() => {
        clearBoardIndex(boardId);
        setDocument(boardId, 'board', boardId, boardText(name, description));
        indexVisibleRecords(statement.objectsInBoard.iterate(boardId), statement.commentsInBoard.iterate(boardId));
        statement.bumpObjectGeneration.run(boardId);
      });
    },
    /** Compte cette recherche dans le fil qui la reçoit, avant de la confier à un poste. */
    charge(userId, query) { if (searchTerms(query).length) charge(userId); },
    search(userId, query, allowedOrganizations = null) {
      const terms = searchTerms(query);
      if (!terms.length) return [];
      if (!charged) charge(userId);
      const expression = matchExpression(terms);
      const account = { userId };
      const rows = allowedOrganizations === null ? statement.search.all(account, expression, resultLimit)
        : statement.ssoSearch.all(account, expression, allowedOrganizations, resultLimit);
      return rows.flatMap((row) => {
        const text = row.kind === 'board' ? boardExcerpt(row.name, row.description, terms)
          : excerpt(row.kind === 'comment' ? row.body : (objectText(JSON.parse(row.payload)) ?? ''), terms);
        return text ? [{
          kind: row.kind, boardId: row.board_id, boardName: row.name, sourceId: row.source_id, excerpt: text,
          ...(row.status ? { boardStatus: row.status } : {}),
        }] : [];
      });
    },
  };
}
