import { runTransaction } from './database.mjs';
import { organizationSsoBoardVisibility } from './organization-sso-gate.mjs';
import { randomUUID } from 'node:crypto';
import { commentPlaceSummary } from './comment-places.mjs';
import { identifier, invalid, RequestError } from './validation.mjs';

const notificationKinds = ['mention', 'board-mention', 'thread-reply', 'board-comment'];

/** Ce que chacun peut couper, une fois le contrat des avis choisis installé. */
export const notificationChoices = ['mention', 'thread-reply', 'board-comment', 'board-entered', 'invitation-used', 'facilitator'];
const choiceOf = kind => kind === 'board-mention' ? 'mention' : kind;

export function notificationChoiceInput(input) {
  const { kind, enabled } = input;
  if (Object.keys(input).length !== 2 || !notificationChoices.includes(kind) || typeof enabled !== 'boolean') throw invalid('Le choix de notification est invalide.');
  return { kind, enabled };
}

const notificationTable = (table) => `
  CREATE TABLE ${table} (
    ordinal INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    recipient_id TEXT NOT NULL,
    board_id TEXT NOT NULL,
    comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN (${notificationKinds.map(kind => `'${kind}'`).join(', ')})),
    read INTEGER NOT NULL DEFAULT 0 CHECK (read IN (0, 1)),
    UNIQUE (recipient_id, comment_id),
    FOREIGN KEY (board_id, recipient_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE
  ) STRICT;
`;

const notificationIndexes = `
  CREATE INDEX IF NOT EXISTS notifications_recipient ON notifications(recipient_id, ordinal DESC);
  CREATE INDEX IF NOT EXISTS notifications_unread ON notifications(recipient_id) WHERE read = 0;
  CREATE INDEX IF NOT EXISTS notifications_board ON notifications(board_id, recipient_id);
  CREATE INDEX IF NOT EXISTS notifications_comment ON notifications(comment_id);
`;

export const notificationSchema = `
  ${notificationTable('IF NOT EXISTS notifications')}
  ${notificationIndexes}
  CREATE TABLE IF NOT EXISTS notification_board_mention_limits (
    board_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    last_at INTEGER NOT NULL,
    PRIMARY KEY (board_id, user_id),
    FOREIGN KEY (board_id, user_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS notification_direct_mention_limits (
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reset_at INTEGER NOT NULL,
    deliveries INTEGER NOT NULL,
    PRIMARY KEY (author_id, recipient_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS notification_direct_mention_expiry ON notification_direct_mention_limits(reset_at);
`;

export const cardAssignmentNotificationSchema = `
  CREATE TABLE IF NOT EXISTS card_assignment_notifications (
    ordinal INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    comment_anchor INTEGER NOT NULL,
    recipient_id TEXT NOT NULL,
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    object_generation INTEGER NOT NULL,
    board_revision INTEGER NOT NULL,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0 CHECK (read IN (0, 1)),
    UNIQUE (board_id, board_revision),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE,
    FOREIGN KEY (board_id, recipient_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX IF NOT EXISTS card_assignment_notifications_recipient
    ON card_assignment_notifications(recipient_id, ordinal DESC);
  CREATE INDEX IF NOT EXISTS card_assignment_notifications_board
    ON card_assignment_notifications(board_id, recipient_id);
  CREATE INDEX IF NOT EXISTS card_assignment_notifications_object
    ON card_assignment_notifications(board_id, object_id);
  CREATE TABLE IF NOT EXISTS card_assignment_notification_opt_outs (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS respect_card_assignment_notification_opt_out
    BEFORE INSERT ON card_assignment_notifications
    WHEN EXISTS (SELECT 1 FROM card_assignment_notification_opt_outs WHERE user_id = NEW.recipient_id)
    BEGIN
      SELECT RAISE(IGNORE);
    END;
  CREATE TRIGGER IF NOT EXISTS discard_deleted_card_assignment_notifications
    AFTER UPDATE OF deleted ON board_objects WHEN NEW.deleted = 1 AND OLD.deleted = 0
    BEGIN
      DELETE FROM card_assignment_notifications WHERE board_id = NEW.board_id AND object_id = NEW.id;
    END;
  CREATE TRIGGER IF NOT EXISTS discard_archived_card_assignment_notifications
    AFTER UPDATE OF archived ON boards WHEN NEW.archived <> 0 AND OLD.archived = 0
    BEGIN
      DELETE FROM card_assignment_notifications WHERE board_id = NEW.id;
    END;
`;

export function migrateNotificationKinds(db) {
  const table = db.prepare("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'notifications'");
  const needsUpgrade = () => {
    const { sql } = table.get();
    return notificationKinds.some(kind => !sql.includes(`'${kind}'`));
  };
  if (!needsUpgrade()) return;
  runTransaction(db, () => {
    if (needsUpgrade()) {
      db.exec(`
        ${notificationTable('notifications_thread_upgrade')}
        INSERT INTO notifications_thread_upgrade (ordinal, id, recipient_id, board_id, comment_id, kind, read)
          SELECT ordinal, id, recipient_id, board_id, comment_id, kind, read FROM notifications;
        INSERT INTO sqlite_sequence(name, seq)
          SELECT 'notifications_thread_upgrade', seq FROM sqlite_sequence WHERE name = 'notifications'
          AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'notifications_thread_upgrade');
        UPDATE sqlite_sequence
          SET seq = max(seq, coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'notifications'), seq))
          WHERE name = 'notifications_thread_upgrade';
        DROP TABLE notifications;
        ALTER TABLE notifications_thread_upgrade RENAME TO notifications;
        ${notificationIndexes}
      `);
    }
  });
}

const maxDirectMentions = 20;
const maxBoardMentions = 500;
const boardMentionInterval = 60_000;
const directMentionInterval = 10 * 60_000;
const repeatedDirectMentions = 10;
const maxPerRecipient = 1000;
const maxPageSize = 100;
const defaultPageSize = 30;
/** Comptes nommés par une annonce entre pods, de 1000 caractères au plus. */
const peoplePerNews = 25;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalidMentions() {
  return invalid('Les mentions doivent désigner des membres de ce tableau.');
}

export function commentMentions({ mentions = [], mentionBoard = false }) {
  if (!Array.isArray(mentions) || mentions.length > maxDirectMentions || typeof mentionBoard !== 'boolean') {
    throw invalidMentions();
  }
  const ids = mentions.map((id) => {
    if (typeof id !== 'string' || !uuidPattern.test(id)) throw invalidMentions();
    return id.toLowerCase();
  });
  return { mentions: [...new Set(ids)], mentionBoard };
}

export function notificationQuery(params) {
  const limit = params.get('limit');
  const unread = params.get('unread');
  const cursor = params.get('cursor');
  const boardId = params.get('boardId');
  if ((limit !== null && (!/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > maxPageSize))
    || (unread !== null && unread !== '1' && unread !== '0')
    || (cursor !== null && !uuidPattern.test(cursor))) {
    throw invalid('Filtres de notifications invalides.');
  }
  return {
    limit: limit === null ? defaultPageSize : Number(limit),
    unread: unread === '1',
    cursor: cursor?.toLowerCase() ?? null,
    boardId: boardId === null ? null : identifier(boardId),
  };
}

function summary(row) {
  return {
    id: row.id, kind: row.kind, boardId: row.board_id, boardName: row.board_name, commentId: row.comment_id,
    ...(row.comment_id === null ? { objectId: row.object_id } : commentPlaceSummary(row.object_id)),
    authorName: row.author_name, snippet: row.snippet, createdAt: row.created_at, read: Boolean(row.read),
  };
}

export function createNotifications(db, { canEdit, transaction, ssoVisibilityFor, choices = () => false, placeCurtain = () => null, tellPods = () => {} }) {
  /** Une étape masquée l’est aussi dans la boîte de réception : ni le texte de l’objet, ni celui du commentaire n’en sortent. */
  function concealed(rows) {
    const curtains = new Map();
    return rows.map(row => {
      if (row.object_id === null) return summary(row);
      if (!curtains.has(row.board_id)) curtains.set(row.board_id, placeCurtain(row.board_id));
      return curtains.get(row.board_id)?.(row.object_id) ? { ...summary({ ...row, snippet: 'Contenu masqué' }), concealed: true } : summary(row);
    });
  }

  const liveBoard = 'JOIN boards b ON b.id = n.board_id AND b.archived = 0';
  const notificationDetails = `
    SELECT n.id, n.kind, n.board_id, n.comment_id, n.read, b.name AS board_name, c.object_id, c.created_at,
      n.ordinal AS anchor, 0 AS lane, 0 AS ordinal,
      u.name AS author_name,
      CASE WHEN length(c.body) > 220 THEN substr(c.body, 1, 219) || '…' ELSE substr(c.body, 1, 220) END AS snippet
    FROM notifications n ${liveBoard}
    JOIN comments c ON c.id = n.comment_id AND c.board_id = n.board_id
    JOIN users u ON u.id = c.user_id
  `;
  const cardAssignmentDetails = `
    SELECT n.id, 'card-assignment' AS kind, n.board_id, NULL AS comment_id, n.read,
      b.name AS board_name, n.object_id, n.created_at,
      n.comment_anchor AS anchor, 1 AS lane, n.ordinal,
      u.name AS author_name,
      substr(COALESCE(NULLIF(trim(json_extract(o.payload, '$.text'), char(9,10,13,32)), ''), 'Carte sans titre'), 1, 220) AS snippet
    FROM card_assignment_notifications n ${liveBoard}
    JOIN board_objects o ON o.board_id = n.board_id AND o.id = n.object_id
      AND o.created_revision = n.object_generation AND o.deleted = 0
    JOIN users u ON u.id = n.author_id
  `;
  // Un nom ne se montre que tant que son auteur a lui aussi accès au tableau ; le destinataire, lui, perd ses lignes avec son accès.
  const accountNoticeDetails = `
    SELECT n.id, n.kind, n.board_id, NULL AS comment_id, n.read,
      b.name AS board_name, NULL AS object_id, n.created_at,
      n.comment_anchor AS anchor, 2 AS lane, n.ordinal,
      u.name AS author_name, '' AS snippet
    FROM account_notices n ${liveBoard}
    JOIN board_members present ON present.board_id = n.board_id AND present.user_id = n.author_id
      AND NOT EXISTS (SELECT 1 FROM scim_directory_users d WHERE d.user_id = n.author_id AND d.active = 0)
    JOIN users u ON u.id = n.author_id
  `;
  const recipientActivity = (scope = '', notices = false) => `(
    ${notificationDetails} WHERE n.recipient_id = :recipient ${scope}
    UNION ALL
    ${cardAssignmentDetails} WHERE n.recipient_id = :recipient ${scope}
    ${notices ? `UNION ALL ${accountNoticeDetails} WHERE n.recipient_id = :recipient ${scope}` : ''}
  )`;
  const readQueries = (activity) => ({
    page: `SELECT * FROM ${activity}
      WHERE (:anchor IS NULL OR (anchor, lane, ordinal) < (:anchor, :lane, :ordinal))
      AND (:boardId IS NULL OR board_id = :boardId) AND (:unread = 0 OR read = 0)
      ORDER BY anchor DESC, lane DESC, ordinal DESC LIMIT :limit`,
    unread: `SELECT count(*) AS unread FROM ${activity} WHERE read = 0`,
    select: `SELECT * FROM ${activity} WHERE id = :id`,
  });
  const ssoScope = `AND ${organizationSsoBoardVisibility('b.id', ':ssoAllowed')}`;
  const prepareAll = queries => Object.fromEntries(Object.entries(queries).map(([name, sql]) => [name, db.prepare(sql)]));
  const scopedQueries = ssoVisibilityFor ? prepareAll(readQueries(recipientActivity(ssoScope))) : null;
  // Le contrat peut arriver pendant que le service tourne : ses requêtes ne se préparent qu’une fois ses tables présentes.
  let optional;
  const extra = () => {
    if (!choices()) return null;
    return optional ??= { ...prepareAll({
      refusals: 'SELECT kind FROM notification_refusals WHERE user_id = ?',
      refuses: 'SELECT 1 FROM notification_refusals WHERE user_id = ? AND kind = ?',
      refuse: 'INSERT INTO notification_refusals (user_id, kind) VALUES (?, ?) ON CONFLICT DO NOTHING',
      accept: 'DELETE FROM notification_refusals WHERE user_id = ? AND kind = ?',
      insert: `INSERT INTO account_notices (id, comment_anchor, recipient_id, board_id, kind, author_id, created_at)
        VALUES (?, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'notifications'), 0), ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      trim: `DELETE FROM account_notices WHERE recipient_id = ? AND ordinal < (
        SELECT ordinal FROM account_notices WHERE recipient_id = ? ORDER BY ordinal DESC LIMIT 1 OFFSET ?)`,
      arrived: "SELECT 1 FROM account_notices WHERE recipient_id = ? AND board_id = ? AND author_id = ? AND kind IN ('board-entered', 'invitation-used')",
      setRead: 'UPDATE account_notices SET read = ? WHERE recipient_id = ? AND id = ?',
      discard: 'DELETE FROM account_notices WHERE recipient_id = ? AND board_id = ? AND kind = ?',
      discardRecipient: 'DELETE FROM account_notices WHERE recipient_id = ? AND board_id = ?',
      recipientOnBoards: 'SELECT 1 FROM account_notices WHERE recipient_id = ? AND board_id IN (SELECT value FROM json_each(?)) LIMIT 1',
    }), queries: prepareAll(readQueries(recipientActivity('', true))),
    scoped: ssoVisibilityFor ? prepareAll(readQueries(recipientActivity(ssoScope, true))) : null };
  };
  const statement = Object.fromEntries(Object.entries({
    member: 'SELECT 1 FROM board_members WHERE board_id = ? AND user_id = ?',
    boardMembers: 'SELECT user_id FROM board_members WHERE board_id = ? ORDER BY user_id LIMIT ?',
    boardMention: `INSERT INTO notification_board_mention_limits (board_id, user_id, last_at) VALUES (?, ?, ?)
      ON CONFLICT (board_id, user_id) DO UPDATE SET last_at = excluded.last_at
      WHERE last_at <= excluded.last_at - ?`,
    removeExpiredDirectLimits: 'DELETE FROM notification_direct_mention_limits WHERE reset_at <= ?',
    directMention: `INSERT INTO notification_direct_mention_limits (author_id, recipient_id, reset_at, deliveries)
      VALUES (?, ?, ?, 1) ON CONFLICT (author_id, recipient_id) DO UPDATE SET deliveries = deliveries + 1 WHERE deliveries < ?`,
    // Un commentaire suivi par toute une salle s’annonce et se range en trois demandes, quel que soit le nombre de personnes.
    insert: `INSERT INTO notifications (id, recipient_id, board_id, comment_id, kind)
      SELECT json_extract(entry.value, '$[0]'), json_extract(entry.value, '$[1]'), ?, ?, json_extract(entry.value, '$[2]') FROM json_each(?) entry ORDER BY CAST(entry.key AS INTEGER)`,
    crowded: `SELECT recipient_id FROM notifications WHERE recipient_id IN (SELECT value FROM json_each(?)) GROUP BY recipient_id HAVING count(*) > ?`,
    trim: `DELETE FROM notifications WHERE ordinal IN (SELECT ordinal FROM (
      SELECT ordinal, row_number() OVER (PARTITION BY recipient_id ORDER BY ordinal DESC) AS place
      FROM notifications WHERE recipient_id IN (SELECT value FROM json_each(?))) AS ranked WHERE place > ?)`,
    ...readQueries(recipientActivity()),
    setRead: 'UPDATE notifications SET read = ? WHERE recipient_id = ? AND id = ?',
    boardRecipients: 'SELECT DISTINCT recipient_id FROM notifications WHERE board_id = ?',
    discardBoard: 'DELETE FROM notifications WHERE board_id = ?',
    discardBoardCooldowns: 'DELETE FROM notification_board_mention_limits WHERE board_id = ?',
    discardRecipient: 'DELETE FROM notifications WHERE board_id = ? AND recipient_id = ?',
    recipientOnBoards: `SELECT 1 FROM notifications
      WHERE recipient_id = ? AND board_id IN (SELECT value FROM json_each(?)) LIMIT 1`,
    commentRecipients: 'SELECT recipient_id FROM notifications WHERE comment_id = ? AND board_id = ?',
    discardComment: 'DELETE FROM notifications WHERE comment_id = ? AND board_id = ?',
    insertCardAssignment: `INSERT INTO card_assignment_notifications
      (id, comment_anchor, recipient_id, board_id, object_id, object_generation, board_revision, author_id, created_at)
      VALUES (?, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'notifications'), 0), ?, ?, ?, ?, ?, ?, ?)`,
    trimCardAssignments: `DELETE FROM card_assignment_notifications WHERE recipient_id = ? AND ordinal < (
      SELECT ordinal FROM card_assignment_notifications WHERE recipient_id = ? ORDER BY ordinal DESC LIMIT 1 OFFSET ?
    )`,
    setCardAssignmentRead: 'UPDATE card_assignment_notifications SET read = ? WHERE recipient_id = ? AND id = ?',
    cardAssignmentBoardRecipients: 'SELECT DISTINCT recipient_id FROM card_assignment_notifications WHERE board_id = ?',
    discardCardAssignments: 'DELETE FROM card_assignment_notifications WHERE board_id = ? AND object_id = ? RETURNING recipient_id',
    discardBoardCardAssignments: 'DELETE FROM card_assignment_notifications WHERE board_id = ? AND recipient_id = ?',
    cardAssignmentRecipientOnBoards: `SELECT 1 FROM card_assignment_notifications
      WHERE recipient_id = ? AND board_id IN (SELECT value FROM json_each(?)) LIMIT 1`,
    cardAssignmentOptOut: 'SELECT 1 FROM card_assignment_notification_opt_outs WHERE user_id = ?',
    optOutCardAssignments: 'INSERT INTO card_assignment_notification_opt_outs (user_id) VALUES (?) ON CONFLICT DO NOTHING',
    optInCardAssignments: 'DELETE FROM card_assignment_notification_opt_outs WHERE user_id = ?',
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  function reader(userId, principal) {
    const allowed = ssoVisibilityFor?.(userId, principal) ?? null;
    return allowed === null
      ? { queries: extra()?.queries ?? statement, parameters: { recipient: userId } }
      : { queries: extra()?.scoped ?? scopedQueries, parameters: { recipient: userId, ssoAllowed: allowed } };
  }

  function preferences(userId) {
    const refused = new Set(extra()?.refusals.all(userId).map(({ kind }) => kind));
    return { cardAssignments: !statement.cardAssignmentOptOut.get(userId),
      ...(choices() && { choices: Object.fromEntries(notificationChoices.map(kind => [kind, !refused.has(kind)])) }) };
  }

  /** `withheld` : personnes trop souvent mentionnées par cet auteur ; le commentaire part, sans nouvel avis pour elles. */
  function recipientsFor(board, authorId, { mentions, mentionBoard }, withheld = []) {
    if (mentionBoard && !canEdit(board.role)) {
      throw new RequestError(403, 'forbidden', 'Seuls les éditeurs peuvent mentionner le tableau.');
    }
    const recipients = new Map();
    for (const userId of mentions) {
      if (!statement.member.get(board.id, userId)) throw invalidMentions();
      recipients.set(userId, 'mention');
    }
    const directRecipients = mentions.filter((userId) => userId !== authorId);
    if (directRecipients.length) {
      const time = Date.now();
      statement.removeExpiredDirectLimits.run(time);
      for (const userId of directRecipients) {
        if (!statement.directMention.run(authorId, userId, time + directMentionInterval, repeatedDirectMentions).changes) {
          recipients.delete(userId);
          withheld.push(userId);
        }
      }
    }
    if (!mentionBoard) return recipients;
    const members = statement.boardMembers.all(board.id, maxBoardMentions + 1);
    if (members.length > maxBoardMentions) {
      throw new RequestError(409, 'board_mention_limit', 'Ce tableau compte trop de membres pour une mention collective.');
    }
    if (!statement.boardMention.run(board.id, authorId, Date.now(), boardMentionInterval).changes) {
      throw new RequestError(429, 'rate_limited', 'Attendez une minute entre deux mentions du tableau.');
    }
    for (const { user_id: userId } of members) if (!recipients.has(userId)) recipients.set(userId, 'board-mention');
    return recipients;
  }

  /**
   * Les pages de ces personnes, sur les autres pods, relisent leur boîte (pod-rights.mjs). L’annonce s’enregistre avec le changement :
   * jamais l’une sans l’autre, et un travail rejoué n’en laisse qu’une. Ce pod-ci prévient les siennes lui-même.
   */
  function tell(boardId, people) {
    for (let from = 0; from < people.length; from += peoplePerNews) tellPods('inbox', boardId, people.slice(from, from + peoplePerNews).join(' '));
  }

  return {
    recipientsFor,
    commentRecipients(boardId, commentId, { remove = false } = {}) {
      const recipients = statement.commentRecipients.all(commentId, boardId).map(({ recipient_id }) => recipient_id);
      if (remove && recipients.length) {
        statement.discardComment.run(commentId, boardId);
        tell(boardId, recipients);
      }
      return recipients;
    },
    deliver(boardId, commentId, recipients) {
      if (!recipients.size) return;
      const people = [...recipients.keys()];
      statement.insert.run(boardId, commentId, JSON.stringify(Array.from(recipients, ([userId, kind]) => [randomUUID(), userId, kind])));
      const crowded = statement.crowded.all(JSON.stringify(people), maxPerRecipient).map(row => row.recipient_id);
      if (crowded.length) statement.trim.run(JSON.stringify(crowded), maxPerRecipient);
      tell(boardId, people);
    },
    deliverCardAssignment({ boardId, objectId, generation, revision, authorId, recipientId, time }) {
      const inserted = statement.insertCardAssignment.run(randomUUID(), recipientId, boardId, objectId, generation, revision, authorId, time).changes;
      if (!inserted) return false;
      statement.trimCardAssignments.run(recipientId, recipientId, maxPerRecipient - 1);
      tell(boardId, [recipientId]);
      return true;
    },
    /** Retire qui a coupé ce type d’avis. L’auteur n’en est pas averti. */
    withoutRefused(recipients) {
      const installed = extra();
      if (installed) for (const [userId, kind] of recipients) if (installed.refuses.get(userId, choiceOf(kind))) recipients.delete(userId);
      return recipients;
    },
    /** Un avis sans commentaire, une seule ligne par personne, tableau et événement. */
    deliverNotice({ boardId, kind, authorId, recipientId, time }) {
      const installed = extra();
      if (!installed || installed.refuses.get(recipientId, kind)) return;
      // Venue par invitation puis revenue par l’adresse : la même arrivée.
      if (kind !== 'facilitator' && installed.arrived.get(recipientId, boardId, authorId)) return;
      if (!installed.insert.run(randomUUID(), recipientId, boardId, kind, authorId, time).changes) return;
      installed.trim.run(recipientId, recipientId, maxPerRecipient - 1);
      tell(boardId, [recipientId]);
    },
    discardNotice(boardId, kind, recipientId) { if (extra()?.discard.run(recipientId, boardId, kind).changes) tell(boardId, [recipientId]); },
    /** `choices` n’est là que si ces choix existent sur cette installation. */
    preferences,
    setPreferences(userId, cardAssignments) {
      (cardAssignments ? statement.optInCardAssignments : statement.optOutCardAssignments).run(userId);
      return preferences(userId);
    },
    setChoice(userId, { kind, enabled }) {
      const installed = extra();
      if (!installed) throw new RequestError(409, 'notification_choices_not_installed', 'Ce choix n’est pas disponible sur cette installation.');
      (enabled ? installed.accept : installed.refuse).run(userId, kind);
      return preferences(userId);
    },
    cardAssignmentBoardRecipients: boardId => statement.cardAssignmentBoardRecipients.all(boardId).map(({ recipient_id }) => recipient_id),
    discardCardAssignments(boardId, objectId) {
      const recipients = [...new Set(statement.discardCardAssignments.all(boardId, objectId).map(({ recipient_id }) => recipient_id))];
      tell(boardId, recipients);
      return recipients;
    },
    list(userId, { limit, unread, cursor, boardId }, principal) {
      return transaction(() => {
        const { queries, parameters } = reader(userId, principal);
        const before = cursor === null ? null : queries.select.get({ ...parameters, id: cursor });
        if (before === undefined) throw new RequestError(409, 'notification_cursor_changed', 'Actualisez la boîte de réception.');
        const rows = queries.page.all({ ...parameters, anchor: before?.anchor ?? null, lane: before?.lane ?? null,
          ordinal: before?.ordinal ?? null, boardId, unread: Number(unread), limit: limit + 1 });
        const notifications = concealed(rows.slice(0, limit));
        const nextCursor = rows.length > limit ? notifications.at(-1).id : null;
        return { notifications, unreadCount: queries.unread.get(parameters).unread, nextCursor };
      }, 'DEFERRED');
    },
    setRead(userId, id, read, principal) {
      return transaction(() => {
        const { queries, parameters } = reader(userId, principal);
        const row = queries.select.get({ ...parameters, id });
        if (!row) throw new RequestError(404, 'notification_not_found', 'Notification introuvable.');
        const changed = Boolean(row.read) !== read;
        if (changed) {
          (row.lane === 2 ? extra().setRead : row.lane === 1 ? statement.setCardAssignmentRead : statement.setRead).run(Number(read), userId, id);
          tell(row.board_id, [userId]);
        }
        return { notification: concealed([{ ...row, read }])[0], unreadCount: queries.unread.get(parameters).unread, changed };
      });
    },
    discardBoard(boardId) {
      const recipients = statement.boardRecipients.all(boardId).map(({ recipient_id }) => recipient_id);
      statement.discardBoard.run(boardId);
      statement.discardBoardCooldowns.run(boardId);
      tell(boardId, recipients);
      return recipients;
    },
    discardRecipient(boardId, recipientId) {
      const comments = statement.discardRecipient.run(boardId, recipientId).changes;
      const assignments = statement.discardBoardCardAssignments.run(boardId, recipientId).changes;
      const notices = extra()?.discardRecipient.run(recipientId, boardId).changes ?? 0;
      const changed = comments + assignments + notices > 0;
      if (changed) tell(boardId, [recipientId]);
      return changed;
    },
    hasRecipientOnBoards: (recipientId, boards) => Boolean(statement.recipientOnBoards.get(recipientId, boards)
      || statement.cardAssignmentRecipientOnBoards.get(recipientId, boards) || extra()?.recipientOnBoards.get(recipientId, boards)),
  };
}
