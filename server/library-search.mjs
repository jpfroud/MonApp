import { organizationSsoBoardVisibility } from './organization-sso-gate.mjs';
import { boardChartText, decodeBoardChart } from './board-chart.mjs';
import { boardDocumentText, decodeBoardDocument } from './board-document.mjs';
import { foldText } from './fold-text.mjs';
import { prefixOf } from './former-name.mjs';
import { identifier, invalid, requiredText, RequestError } from './validation.mjs';

const schemaVersion = 7;
const resultLimit = 30;
/** Relu une seule fois, si des résultats ont été écartés : assez pour en trouver d’autres sans parcourir une grande installation. */
const widerLimit = 300;
const termLimit = 8;
const termPattern = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu;
const visibleTextObjects = new Set(['sticky', 'rect', 'ellipse', 'text', 'code', 'document', 'chart', 'frame', 'card', 'table', 'line', 'arrow', 'connector']);
const objectIndexBatchBytes = 256 * 1024;
const objectIndexBatchRows = 512;

/** Écritures sans espaces entre les mots : chaque signe s’y range comme un mot, et une recherche y devient une suite de signes. */
const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー\p{Script=Bopomofo}\p{Script=Yi}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const unspacedSigns = new RegExp(unspaced.source, 'gu');
/** PostgreSQL coupe un mot à chaque voyelle du hindi ou du thaï et perd le signe de « バ » : ces marques se rangent donc en lettres. */
const marked = text => text.replace(/\p{M}/gu, mark => {
  const letters = `m${mark.codePointAt(0).toString(16)}`;
  return unspaced.test(mark) || /[\u3099\u309a]/u.test(mark) ? ` ${letters} ` : letters;
});
/** Forme commune d’un texte et d’une recherche : plié comme dans la page, chaque signe chinois, japonais ou thaï à part. */
const indexed = text => marked(foldText(text).replace(unspacedSigns, sign => /\p{M}/u.test(sign) ? sign : ` ${sign} `)).trim();
/** Sépare les deux formes : aucune suite de mots ne passe de l’une à l’autre. */
const nextForm = '0canevif0';
/**
 * Un texte se range tel quel, comme toujours : une version d’avant et la détection des contenus sensibles le cherchent ainsi. Sa forme commune le suit
 * si elle en diffère. Un texte rangé par une version d’avant n’a que la première jusqu’à sa prochaine modification ; `matchExpression` cherche les deux.
 */
function normalizedDocumentText(value) {
  const text = value?.trim().normalize('NFC');
  if (!text) return text;
  const words = form => form.replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim(), common = indexed(text);
  return words(common) === words(fold(text)) ? text : `${text}\n${nextForm}\n${common}`;
}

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
  const prefix = object.type === 'table' && prefixOf('table', text);
  if (!prefix) return text;
  try {
    const rows = JSON.parse(text.slice(prefix.length));
    if (Array.isArray(rows) && rows.every(row => Array.isArray(row) && row.every(cell => typeof cell === 'string'))) {
      return rows.flat().join(' ');
    }
  } catch {
    // The board displays malformed legacy cells as plain text.
  }
  return text;
}

/** Ce que la page des résultats resserre : `space`, un espace de travail ou '' pour ce qui n’en a pas ; `owner`, une personne ; `except`, toutes les autres. */
export function searchFilter({ space, owner, except }) {
  return { ...(space !== undefined && { space: space === '' ? '' : identifier(space) }),
    ...(owner !== undefined && { owner: identifier(owner) }), ...(except !== undefined && { except: identifier(except) }) };
}

export function searchTerms(query) {
  if (typeof query !== 'string' || query.length > 80) throw invalid('La recherche accepte jusqu’à 80 caractères.');
  const text = requiredText(query, 'La recherche', 80).normalize('NFC');
  const terms = text.replace(/[\u00ad\u0640\u200b-\u200f]/gu, '').match(termPattern) ?? [];
  if (terms.length > termLimit) throw invalid('La recherche accepte jusqu’à huit termes.');
  return terms;
}

/** Début de mot : trois signes, ou deux syllabes coréennes, que leurs particules suivent sans espace. */
function acceptsPrefix(token) {
  return [...token].length >= (/\p{Script=Hangul}/u.test(token) ? 2 : 3) || unspaced.test(token);
}

/** Forme des textes rangés par une version d’avant. */
const fold = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase();
/** « coeur » se tape souvent pour « cœur », et l’inverse. */
const joined = text => fold(text).replaceAll('oe', 'œ').replaceAll('ae', 'æ');

/** Mots de toute l’expression, relus dans chaque texte par PostgreSQL : quatre fois une recherche de huit termes au plus. Au-delà, un mot ne se cherche que tel qu’il est écrit. */
const writtenLimit = 32;

/** `common` : seulement la forme commune, sans celle des versions d’avant. Sans parenthèses, que la recherche de PostgreSQL ne lit pas : chaque choix de graphies fait une suite de AND, séparée par OR. */
export function matchExpression(terms, common = false) {
  let choices = [[]];
  for (const term of terms) {
    const spellings = common ? [indexed(term)] : [...new Set([fold(term), indexed(term), joined(term)])];
    const written = spellings.length > 1 && choices.length * spellings.length * terms.length <= writtenLimit ? spellings : [common || unspaced.test(term) ? indexed(term) : term];
    choices = choices.flatMap(words => written.map(word => [...words, word]));
  }
  return choices.map(words => words.map((word, index) => {
    const prefix = index === terms.length - 1 && acceptsPrefix(terms[index]) ? '*' : '';
    return `"${word.replaceAll('"', '""')}"${prefix}`;
  }).join(' AND ')).join(' OR ');
}

function excerpt(text, terms) {
  const content = text.trim().replace(/\s+/gu, ' ');
  const plain = text => foldText(text).normalize('NFC'), folded = terms.map(plain);
  const last = folded.at(-1);
  let offset = 0;
  for (const match of content.matchAll(termPattern)) {
    const word = plain(match[0]);
    const within = Math.max(-1, ...folded.filter(term => unspaced.test(term)).map(term => word.indexOf(term)));
    if (within >= 0 || folded.includes(word) || (acceptsPrefix(last) && word.startsWith(last))) {
      offset = Math.max(0, match.index + Math.max(0, within) - 44);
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
  const titleWords = Array.from(name.normalize('NFC').matchAll(termPattern), ([word]) => foldText(word));
  const remaining = terms.filter((term, index) => {
    const token = foldText(term);
    const prefix = index === terms.length - 1 && acceptsPrefix(term);
    return !titleWords.some(word => word === token || unspaced.test(token) && word.includes(token) || (prefix && word.startsWith(token)));
  });
  return remaining.length ? excerpt(description, remaining) : excerpt(name, terms);
}

export function createLibrarySearch(db, transaction, { ssoScoped = false } = {}) {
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
    indexedObjects: "SELECT source_id FROM library_search_documents WHERE board_id = ? AND kind = 'object'",
    adoptObjects: "UPDATE library_search_documents SET board_id = ? WHERE board_id = ? AND kind = 'object'",
    addDocument: 'INSERT INTO library_search_documents (board_id, kind, source_id) VALUES (?, ?, ?)',
    addText: `INSERT INTO library_search_fts (rowid, body)
      SELECT document_id, ? FROM library_search_documents WHERE board_id = ? AND kind = ? AND source_id = ?`,
    addNewDocuments: `INSERT /* board ?0 */ INTO library_search_documents (board_id, kind, source_id)
      SELECT ?, ?, json_extract(entry.value, '$[0]') FROM json_each(?) entry ORDER BY CAST(entry.key AS INTEGER)`,
    // Scan the bounded JSON batch once, then look up each document by its unique key.
    addNewTexts: `INSERT INTO library_search_fts (rowid, body)
      SELECT d.document_id, json_extract(entry.value, '$[1]') FROM json_each(?) entry
      CROSS JOIN library_search_documents d ON d.board_id = ? AND d.kind = ? AND d.source_id = json_extract(entry.value, '$[0]')
      ORDER BY CAST(entry.key AS INTEGER)`,
    removeObjectTexts: `DELETE FROM library_search_fts WHERE rowid IN (SELECT document_id FROM library_search_documents
      WHERE board_id = ? AND kind = 'object' AND source_id IN (SELECT value FROM json_each(?)))`,
    removeObjectDocuments: `DELETE /* board ?0 */ FROM library_search_documents WHERE board_id = ? AND kind = 'object' AND source_id IN (SELECT value FROM json_each(?))`,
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
  }).map(([key, sql]) => [key, db.prepare(sql)]));

  const placed = 'EXISTS (SELECT 1 FROM organization_boards place WHERE place.board_id = b.id';
  const searches = new Map();
  /** Une requête par forme de filtre, préparée à son premier usage. */
  function searchWith(filter, scoped) {
    const { space, owner, except } = filter;
    const key = [scoped, space && 'space', space === '' && 'none', owner && 'owner', except && 'except'].join();
    if (!searches.has(key)) searches.set(key, db.prepare(searchQuery([
      scoped && ` AND ${organizationSsoBoardVisibility('b.id', '?')}`,
      space !== undefined && (space ? ` AND ${placed} AND place.organization_id = ?)` : ` AND NOT ${placed})`),
      owner && ' AND b.owner_id = ?', except && ' AND b.owner_id <> ?',
    ].filter(Boolean).join(''))));
    return searches.get(key);
  }
  if (ssoScoped) searchWith({}, true);
  searchWith({}, false);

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
    const inserted = addNew(boardId, 'object', objects.map(object => [object.id, objectText(object)]));
    if (inserted) statement.advanceObjectGeneration.run(boardId, inserted);
  }

  /** Des textes que rien n’a encore rangés pour ce tableau, par lots ; `entries` : [identifiant, texte]. Rend le nombre de textes rangés. */
  function addNew(boardId, kind, entries) {
    if (!db.isTransaction) throw new Error('A new board search index requires a transaction');
    const batch = [];
    let bytes = 2;
    let inserted = 0;
    function flush() {
      if (!batch.length) return;
      const input = `[${batch.join(',')}]`;
      statement.addNewDocuments.run(boardId, kind, input);
      statement.addNewTexts.run(input, boardId, kind);
      inserted += batch.length;
      batch.length = 0;
      bytes = 2;
    }
    const alone = (id, value) => {
      if (setDocument(boardId, kind, id, value)) inserted++;
    };
    for (const [id, value] of entries) {
      const text = normalizedDocumentText(value);
      if (!text) continue;
      // Keep the original SQLite text bind for code units a JSON extraction may handle differently.
      if (text.includes('\0') || !text.isWellFormed()) {
        flush();
        alone(id, value);
        continue;
      }
      const row = JSON.stringify([id, text]);
      const rowBytes = Buffer.byteLength(row) + 1;
      if (batch.length === objectIndexBatchRows || bytes + rowBytes > objectIndexBatchBytes) flush();
      if (bytes + rowBytes > objectIndexBatchBytes) {
        // Avoid increasing the JSON bound even for a caller outside the HTTP import limit.
        alone(id, value);
      } else {
        batch.push(row);
        bytes += rowBytes;
      }
    }
    flush();
    return inserted;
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

  const rowText = row => row.kind === 'board' ? boardText(row.name, row.description) : row.kind === 'comment' ? row.body ?? '' : row.payload ? objectText(JSON.parse(row.payload)) ?? '' : '';
  /** Requêtes de la reprise, préparées à son premier paquet. */
  let forms;
  const formStatements = () => forms ??= Object.fromEntries(Object.entries({
    // Le rang atteint tient à côté de ceux des tables, comme `notifications_thread_upgrade` : aucune version d’avant ne le lit, et le schéma ne change pas.
    formsReached: 'SELECT seq FROM sqlite_sequence WHERE name = ?',
    formsStart: 'INSERT INTO sqlite_sequence (name, seq) SELECT ?, 0 WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = ?)',
    reachForms: 'UPDATE sqlite_sequence SET seq = ? WHERE name = ? AND seq < ?',
    forgetForms: "DELETE FROM sqlite_sequence WHERE name LIKE 'library_search_forms:%' AND name <> ?",
    formsKept: `SELECT library_search_fts.rowid AS id FROM library_search_fts
      WHERE library_search_fts MATCH ? AND library_search_fts.rowid > ? AND library_search_fts.rowid <= ?`,
    formsAfter: `SELECT d.document_id, d.kind, b.name, meta.description, o.payload, c.body
      FROM library_search_documents d JOIN boards b ON b.id = d.board_id
      LEFT JOIN board_details meta ON d.kind = 'board' AND meta.board_id = b.id
      LEFT JOIN board_objects o ON d.kind = 'object' AND o.board_id = d.board_id AND o.id = d.source_id AND o.deleted = 0
      LEFT JOIN comments c ON d.kind = 'comment' AND c.board_id = d.board_id AND c.id = d.source_id
      WHERE d.document_id > ? ORDER BY d.document_id LIMIT ?`,
  }).map(([key, sql]) => [key, db.prepare(sql)]));
  /** Le rang lu ici, en avance sur celui de la base tant que rien n’est à écrire. */
  let reached, saved;
  /** Les textes des `limit` documents suivants qui attendent encore leur forme commune. */
  function formsAfter(after, limit) {
    const rows = formStatements().formsAfter.all(after, limit), last = rows.at(-1)?.document_id;
    const wanted = rows.flatMap(row => {
      // Un objet illisible ne retient pas la suite.
      try { const text = normalizedDocumentText(rowText(row)); return text?.includes(`\n${nextForm}\n`) ? [[row.document_id, text]] : []; } catch { return []; }
    });
    if (!wanted.length) return { last, count: rows.length, missing: [] };
    const kept = new Set(formStatements().formsKept.all(`"${nextForm}"`, after, last).map(({ id }) => id));
    return { last, count: rows.length, missing: wanted.filter(([id]) => !kept.has(id)) };
  }

  return {
    /**
     * Un paquet de la reprise (library-search-completion.mjs). Les textes se relisent sous le verrou qui les range : aucun plus récent ne s’efface.
     * Chaque version, nommée par `build`, refait le tour : des textes écrits par une version d’avant, après un retour, reprennent ainsi leur forme.
     */
    completeForms(limit, build = '') {
      const name = `library_search_forms:${build}`, statements = formStatements();
      const stored = statements.formsReached.get(name)?.seq;
      const after = Math.max(reached ?? 0, stored ?? 0);
      const found = formsAfter(after, limit);
      const last = found.last ?? after, done = !found.count;
      // Rien à ranger : le rang ne s’écrit que de loin en loin, pour ne pas prendre le verrou de tous à chaque paquet.
      if (found.missing.length || done || last - (saved ?? after) > 20_000) {
        transaction(() => {
          if (stored === undefined) statements.formsStart.run(name, name);
          if (found.missing.length) for (const [id, text] of formsAfter(after, limit).missing) statement.setText.run(id, text);
          statements.reachForms.run(last, name, last);
          if (done) statements.forgetForms.run(name);
        });
        saved = last;
      } else saved ??= after;
      reached = last;
      return { done, read: found.count, written: found.missing.length };
    },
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
    /** Les objets rangés sous un tableau caché passent sous celui qui paraît. */
    adoptObjects(from, to) {
      const { changes } = statement.adoptObjects.run(to, from);
      if (changes) statement.advanceObjectGeneration.run(to, changes);
    },
    /** Les objets de ce tableau déjà rangés. */
    indexedObjects: boardId => new Set(statement.indexedObjects.all(boardId).map(({ source_id: id }) => id)),
    /** `removeObject` pour un geste entier. */
    removeObjects(boardId, objectIds) {
      const ids = JSON.stringify(objectIds);
      statement.removeObjectTexts.run(boardId, ids);
      const { changes } = statement.removeObjectDocuments.run(boardId, ids);
      if (changes) statement.advanceObjectGeneration.run(boardId, changes);
    },
    removeObject: (boardId, objectId) => setObjectDocument(boardId, objectId, null),
    setComment(boardId, commentId, text) { setDocument(boardId, 'comment', commentId, text); },
    removeBoard(boardId) {
      indexWrite(() => {
        clearBoardIndex(boardId);
        statement.bumpObjectGeneration.run(boardId);
      });
    },
    /** `prepared` : tableau caché où les objets de celui-ci sont déjà rangés. */
    restoreBoard(boardId, name, description, prepared) {
      indexWrite(() => {
        clearBoardIndex(boardId);
        setDocument(boardId, 'board', boardId, boardText(name, description));
        if (prepared) statement.adoptObjects.run(boardId, prepared);
        else addNew(boardId, 'object', statement.objectsInBoard.all(boardId).map(({ payload }) => JSON.parse(payload)).map(object => [object.id, objectText(object)]));
        addNew(boardId, 'comment', statement.commentsInBoard.all(boardId).map(({ id, body }) => [id, body]));
        statement.bumpObjectGeneration.run(boardId);
      });
    },
    search(userId, query, allowedOrganizations = null, shown = results => results, filter = {}) {
      const terms = searchTerms(query);
      if (!terms.length) return [];
      const account = { userId };
      const scoped = allowedOrganizations !== null;
      const search = searchWith(filter, scoped);
      const values = [...(scoped ? [allowedOrganizations] : []), ...[filter.space, filter.owner, filter.except].filter(Boolean)];
      const read = (limit, common) => search.all(account, matchExpression(terms, common), ...values, limit);
      // PostgreSQL ignore les voyelles du hindi et du thaï, et le signe de « バ » : ces mots se relisent dans chaque texte trouvé.
      const exact = terms.filter(term => unspaced.test(term) || /\p{M}/u.test(fold(term))).map(foldText);
      const holds = row => { const text = foldText(rowText(row)); return exact.every(term => text.includes(term)); };
      const keep = all => {
        const found = exact.length ? all.filter(holds) : all;
        const kept = new Set(shown(found.map(row => ({ kind: row.kind, boardId: row.board_id, sourceId: row.source_id, row }))).map(({ row }) => row));
        return found.filter(row => kept.has(row));
      };
      // La forme d’avant de ces mots trouve trop : elle ne complète que ce que la forme commune laisse.
      const common = exact.length > 0;
      const first = read(resultLimit, common);
      let rows = keep(first);
      if (first.length === resultLimit && rows.length < first.length) rows = keep(read(widerLimit, common)).slice(0, resultLimit);
      if (common && rows.length < resultLimit) {
        const known = row => `${row.kind} ${row.board_id} ${row.source_id}`, seen = new Set(rows.map(known));
        rows = [...rows, ...keep(read(widerLimit, false)).filter(row => !seen.has(known(row)))].slice(0, resultLimit);
      }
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
