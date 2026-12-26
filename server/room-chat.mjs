import { invalid, RequestError, requireRecord } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const roomChatTextLimit = 1000;
export const roomChatBodyLimit = 8 * 1024;
const pageSize = 30;
const maxPageSize = 100;
const visibleHistory = 500;
const retainedReceipts = 4096;
const rateWindow = 10_000;
const actorRate = 12;
const boardRate = 120;
const hintInterval = 80;
const pendingHintLimit = 256;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const controls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;

export const roomChatSchema = `
  CREATE TABLE IF NOT EXISTS board_room_chat_positions (
    board_id TEXT NOT NULL PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
    cursor INTEGER NOT NULL CHECK (cursor BETWEEN 1 AND ${Number.MAX_SAFE_INTEGER})
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_room_chat_messages (
    board_id TEXT NOT NULL REFERENCES board_room_chat_positions(board_id) ON DELETE CASCADE,
    cursor INTEGER NOT NULL CHECK (cursor BETWEEN 1 AND ${Number.MAX_SAFE_INTEGER}),
    id TEXT NOT NULL CHECK (length(id) = 36),
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    author_name TEXT,
    text TEXT CHECK (text IS NULL OR length(CAST(text AS BLOB)) <= ${roomChatTextLimit * 3}),
    sent_at INTEGER NOT NULL,
    PRIMARY KEY (board_id, cursor),
    UNIQUE (board_id, user_id, id),
    CHECK ((text IS NULL) = (author_name IS NULL))
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_room_chat_visible ON board_room_chat_messages(board_id, cursor) WHERE text IS NOT NULL;
  CREATE INDEX IF NOT EXISTS board_room_chat_by_actor_time ON board_room_chat_messages(user_id, sent_at);
  CREATE INDEX IF NOT EXISTS board_room_chat_by_board_time ON board_room_chat_messages(board_id, sent_at);
`;

export function roomChatInput(value) {
  const { id, text } = requireRecord(value);
  if (Object.keys(value).length !== 2 || typeof id !== 'string' || !uuid.test(id)) throw invalid('Identifiant de message invalide.');
  if (typeof text !== 'string' || text.length > roomChatTextLimit || !text.isWellFormed() || controls.test(text)) {
    throw invalid(phrase('Le message accepte jusqu’à {max} caractères.', { max: roomChatTextLimit }));
  }
  const content = text.replace(/\r\n?/gu, '\n').trim();
  if (!content) throw invalid('Écrivez un message avant de l’envoyer.');
  return { id: id.toLowerCase(), text: content };
}

function readCursor(value, minimum) {
  if (value === null) return null;
  const cursor = Number(value);
  if (!/^(?:0|[1-9]\d{0,15})$/u.test(value) || !Number.isSafeInteger(cursor) || cursor < minimum) {
    throw invalid('Position dans la conversation invalide.');
  }
  return cursor;
}

export function roomChatQuery(params) {
  const seen = new Set();
  for (const name of params.keys()) {
    if (!['before', 'after', 'limit'].includes(name) || seen.has(name)) throw invalid('Pagination de la conversation invalide.');
    seen.add(name);
  }
  const before = readCursor(params.get('before'), 1);
  const after = readCursor(params.get('after'), 0);
  const rawLimit = params.get('limit');
  if (rawLimit !== null && (!/^[1-9]\d{0,2}$/u.test(rawLimit) || Number(rawLimit) > maxPageSize)) {
    throw invalid('Taille de page de la conversation invalide.');
  }
  if (before !== null && after !== null) throw invalid('Choisissez une seule direction pour lire la conversation.');
  return { before, after, limit: rawLimit === null ? pageSize : Number(rawLimit) };
}

function messageOf({ id, cursor, user_id, author_name, text, sent_at }) {
  return { id, cursor, userId: user_id, authorName: author_name, text, createdAt: new Date(sent_at).toISOString() };
}

export function createRoomChat(db, { requireBoard, canComment, transaction, now = Date.now }) {
  const latestCursor = db.prepare('SELECT cursor FROM board_room_chat_positions WHERE board_id = ?');
  const advance = db.prepare(`INSERT INTO board_room_chat_positions (board_id, cursor) VALUES (?, 1)
    ON CONFLICT(board_id) DO UPDATE SET cursor = cursor + 1 RETURNING cursor`);
  const select = 'SELECT id, cursor, user_id, author_name, text, sent_at FROM board_room_chat_messages WHERE board_id = ?';
  const receipt = db.prepare(`${select} AND user_id = ? AND id = ?`);
  const latest = db.prepare(`${select} AND text IS NOT NULL ORDER BY cursor DESC LIMIT ?`);
  const older = db.prepare(`${select} AND text IS NOT NULL AND cursor < ? ORDER BY cursor DESC LIMIT ?`);
  const newer = db.prepare(`${select} AND text IS NOT NULL AND cursor > ? ORDER BY cursor ASC LIMIT ?`);
  const oldest = db.prepare('SELECT cursor FROM board_room_chat_messages WHERE board_id = ? AND text IS NOT NULL ORDER BY cursor LIMIT 1');
  const actorAtLimit = db.prepare(`SELECT 1 FROM board_room_chat_messages WHERE user_id = ? AND sent_at > ? LIMIT 1 OFFSET ${actorRate - 1}`);
  const boardAtLimit = db.prepare(`SELECT 1 FROM board_room_chat_messages WHERE board_id = ? AND sent_at > ? LIMIT 1 OFFSET ${boardRate - 1}`);
  const insert = db.prepare(`INSERT INTO board_room_chat_messages (board_id, cursor, id, user_id, author_name, text, sent_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const trim = db.prepare(`UPDATE board_room_chat_messages SET text = NULL, author_name = NULL
    WHERE board_id = ? AND cursor <= ? AND text IS NOT NULL`);
  const removeReceipts = db.prepare('DELETE FROM board_room_chat_messages WHERE board_id = ? AND cursor <= ?');

  return {
    read(boardId, userId, { before, after, limit }, principal) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, undefined, principal);
        const highWater = latestCursor.get(boardId)?.cursor ?? 0;
        const oldestCursor = oldest.get(boardId)?.cursor ?? null;
        const forward = after !== null;
        let rows;
        if (forward) {
          const firstAvailable = oldestCursor ?? highWater + 1;
          if (after > highWater || after < firstAvailable - 1) {
            throw new RequestError(409, 'room_chat_cursor_expired', 'L’historique a changé. Rechargez les derniers messages.');
          }
          rows = newer.all(boardId, after, limit + 1);
        } else {
          rows = before === null ? latest.all(boardId, limit + 1) : older.all(boardId, before, limit + 1);
        }
        const messages = rows.slice(0, limit).map(messageOf);
        if (!forward) messages.reverse();
        const more = rows.length > limit;
        return {
          messages,
          nextBefore: !forward && more ? messages[0].cursor : null,
          nextAfter: forward && more ? messages.at(-1).cursor : null,
          oldestCursor,
          latestCursor: highWater,
          canWrite: canComment(board.role),
        };
      }, 'DEFERRED');
    },
    send(boardId, { id: userId, name }, { id, text }, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, canComment, principal);
        const previous = receipt.get(boardId, userId, id);
        if (previous) {
          if (previous.text === null) throw new RequestError(410, 'room_chat_message_expired', 'Ce message a quitté l’historique de la conversation.');
          if (previous.text !== text) throw new RequestError(409, 'room_chat_id_conflict', 'Cet identifiant est déjà associé à un autre message.');
          return { message: messageOf(previous), created: false };
        }
        const sentAt = now();
        if (actorAtLimit.get(userId, sentAt - rateWindow) || boardAtLimit.get(boardId, sentAt - rateWindow)) {
          throw new RequestError(429, 'rate_limited', 'Trop de messages ont été envoyés. Réessayez dans un instant.');
        }
        const { cursor } = advance.get(boardId);
        insert.run(boardId, cursor, id, userId, name, text, sentAt);
        if (cursor > visibleHistory) trim.run(boardId, cursor - visibleHistory);
        if (cursor > retainedReceipts) removeReceipts.run(boardId, cursor - retainedReceipts);
        return { message: messageOf({ id, cursor, user_id: userId, author_name: name, text, sent_at: sentAt }), created: true };
      });
    },
    discard: boardId => trim.run(boardId, Number.MAX_SAFE_INTEGER),
  };
}

export function createRoomChatHints(publish) {
  const pending = new Set();
  let timer;
  function flush() {
    timer = undefined;
    const boards = [...pending];
    pending.clear();
    for (const boardId of boards) publish(boardId);
  }
  return {
    note(boardId) {
      if (pending.size < pendingHintLimit) pending.add(boardId);
      timer ??= setTimeout(flush, hintInterval).unref();
    },
    close() {
      clearTimeout(timer);
      timer = undefined;
      pending.clear();
    },
  };
}
