import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { identifier, invalid, requireRecord, requiredText, RequestError } from './validation.mjs';
import { signedBy } from './process-keys.mjs';

const uuidSource = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const uuid = new RegExp('^' + uuidSource + '$', 'iu');
const cursorPattern = new RegExp(`^(${uuidSource})\\.([a-zA-Z0-9_-]{43})$`, 'u');
const maximumPageLength = 20;
const maximumPageBytes = 512 * 1024;
const maximumSequence = 9_223_372_036_854_775_807n;

export const visitorCommentSchema = `
  CREATE TABLE IF NOT EXISTS board_visitor_comment_links (
    link_id TEXT PRIMARY KEY REFERENCES board_visitor_contribution_links(link_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_visitor_comments (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    link_id TEXT NOT NULL,
    author_name TEXT NOT NULL,
    object_id TEXT NOT NULL,
    created_revision INTEGER NOT NULL,
    body TEXT NOT NULL CHECK (length(body) <= 4000),
    created_at INTEGER NOT NULL,
    UNIQUE (board_id, id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS board_visitor_comments_member_page
    ON board_visitor_comments(board_id, object_id, created_revision, sequence DESC);
  CREATE INDEX IF NOT EXISTS board_visitor_comments_link_page
    ON board_visitor_comments(board_id, link_id, object_id, created_revision, sequence DESC);
  CREATE TABLE IF NOT EXISTS board_visitor_comment_receipts (
    board_id TEXT NOT NULL,
    author_id TEXT NOT NULL,
    request_id TEXT NOT NULL,
    request_digest TEXT NOT NULL,
    comment_id TEXT NOT NULL,
    PRIMARY KEY (board_id, author_id, request_id),
    UNIQUE (board_id, comment_id),
    FOREIGN KEY (board_id, comment_id) REFERENCES board_visitor_comments(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
`;

export function visitorCommentInput(input) {
  const { id, objectId, expectedCreatedRevision, text } = requireRecord(input);
  if (Object.keys(input).length !== 4 || !['id', 'objectId', 'expectedCreatedRevision', 'text'].every(key => Object.hasOwn(input, key))
    || typeof id !== 'string' || !uuid.test(id) || !Number.isSafeInteger(expectedCreatedRevision)
    || typeof text !== 'string' || !text.isWellFormed()) {
    throw invalid('Publication de commentaire invalide.');
  }
  return { id: id.toLowerCase(), objectId: identifier(objectId), expectedCreatedRevision, text: requiredText(text, 'Le commentaire', 4000) };
}

function projectComment({ id, object_id, created_revision, author_name, body, created_at }) {
  return { id, objectId: object_id, createdRevision: created_revision, authorName: author_name, text: body,
    createdAt: new Date(created_at).toISOString() };
}

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const badCursor = () => invalid('Repère de commentaires invalide.');

/** `cursorKey` : a new server process requires a fresh first page. Authorization is checked separately for every page. */
export function createVisitorComments(db, cursorKey = randomBytes(32)) {
  const permit = db.prepare('INSERT INTO board_visitor_comment_links (link_id) VALUES (?)');
  const permitted = db.prepare('SELECT 1 FROM board_visitor_comment_links WHERE link_id = ?');
  const insertComment = db.prepare(`INSERT INTO board_visitor_comments
    (board_id, id, link_id, author_name, object_id, created_revision, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertReceipt = db.prepare(`INSERT INTO board_visitor_comment_receipts
    (board_id, author_id, request_id, request_digest, comment_id) VALUES (?, ?, ?, ?, ?)`);
  const receipt = db.prepare(`SELECT c.*, r.request_digest FROM board_visitor_comment_receipts r
    JOIN board_visitor_comments c ON c.board_id = r.board_id AND c.id = r.comment_id
    WHERE r.board_id = ? AND r.author_id = ? AND r.request_id = ?`);
  const exists = db.prepare('SELECT 1 FROM board_visitor_comments WHERE board_id = ? AND object_id = ? AND created_revision = ? LIMIT 1');
  const existsAmong = db.prepare('SELECT 1 FROM board_visitor_comments WHERE board_id = ? AND object_id IN (SELECT value FROM json_each(?)) LIMIT 1');
  const cursorSequence = db.prepare('SELECT sequence FROM board_visitor_comments WHERE board_id = ? AND id = ?');
  cursorSequence.setReadBigInts(true);
  const pageSql = audience => `SELECT id, object_id, created_revision, author_name, body, created_at FROM board_visitor_comments
    WHERE board_id = :boardId AND object_id = :objectId AND created_revision = :createdRevision ${audience}
      AND sequence < :beforeSequence
    ORDER BY sequence DESC LIMIT ${maximumPageLength + 1}`;
  const memberPage = db.prepare(pageSql(''));
  const visitorPage = db.prepare(pageSql('AND link_id = :linkId'));

  function cursorMac(topic, identity, value, key = cursorKey) {
    return createHmac('sha256', key)
      .update(JSON.stringify([topic.boardId, topic.linkId ?? null, topic.objectId, topic.createdRevision, identity, value]))
      .digest();
  }

  function readCursor(topic, identity, cursor) {
    if (cursor === null || cursor === undefined) return maximumSequence;
    const match = typeof cursor === 'string' && cursor.length === 80 && cursorPattern.exec(cursor);
    if (!match) throw badCursor();
    const [, id, mac] = match;
    const actual = Buffer.from(mac, 'base64url');
    if (actual.length !== 32 || actual.toString('base64url') !== mac
      || !signedBy(cursorKey, key => timingSafeEqual(actual, cursorMac(topic, identity, id, key)))) throw badCursor();
    const boundary = cursorSequence.get(topic.boardId, id);
    if (!boundary) throw badCursor();
    return boundary.sequence;
  }

  return {
    permit(linkId) { permit.run(linkId); },
    permitted(linkId) { return Boolean(permitted.get(linkId)); },
    /** Un de ces objets, donnés en liste JSON, a-t-il reçu un commentaire, quelle que soit sa création ? `has` dit ensuite lequel. */
    among(boardId, ids) { return Boolean(existsAmong.get(boardId, ids)); },
    has(boardId, objectId, createdRevision) { return Boolean(exists.get(boardId, objectId, createdRevision)); },
    page(topic, identity, cursor) {
      const { boardId, objectId, createdRevision, linkId } = topic;
      const bindings = { boardId, objectId, createdRevision, beforeSequence: readCursor(topic, identity, cursor) };
      const rows = linkId ? visitorPage.iterate({ ...bindings, linkId }) : memberPage.iterate(bindings);
      const comments = [];
      let nextCursor = null;
      let last;
      let bytes = 512; // Reserve space for the page envelope, separators, and cursor.
      for (const row of rows) {
        const comment = projectComment(row);
        bytes += Buffer.byteLength(JSON.stringify(comment)) + 1;
        if (comments.length === maximumPageLength || bytes > maximumPageBytes) {
          nextCursor = last.id + '.' + cursorMac(topic, identity, last.id).toString('base64url');
          break;
        }
        comments.push(comment);
        last = row;
      }
      return { createdRevision, comments, nextCursor };
    },
    write(topic, author, { id: requestId, text }, time) {
      const { boardId, linkId, objectId, createdRevision } = topic;
      const requestDigest = digest(['visitor-comment:1', linkId, objectId, createdRevision, text]);
      const previous = receipt.get(boardId, author, requestId);
      if (previous) {
        if (previous.link_id !== linkId || previous.object_id !== objectId || previous.created_revision !== createdRevision
          || previous.request_digest !== requestDigest) {
          throw new RequestError(409, 'visitor_comment_conflict', 'Cet identifiant désigne déjà un autre commentaire.');
        }
        return { comment: projectComment(previous), duplicate: true };
      }
      const id = randomUUID();
      const authorName = 'Visiteur ' + digest(['visitor-comment-author:1', boardId, author]).slice(0, 12);
      insertComment.run(boardId, id, linkId, authorName, objectId, createdRevision, text, time);
      insertReceipt.run(boardId, author, requestId, requestDigest, id);
      return { comment: { id, objectId, createdRevision, authorName, text, createdAt: new Date(time).toISOString() },
        duplicate: false, topic };
    },
  };
}
