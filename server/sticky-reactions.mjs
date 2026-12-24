import { createAnonymousObjects } from './anonymous-objects.mjs';
import { identifier, invalid, RequestError } from './validation.mjs';

const kinds = ['approve', 'love', 'laugh', 'surprise', 'think', 'celebrate'];
const maxReactionsPerNote = 8192;
/** Post-it dont une page suit les réactions à la fois : une vue dézoomée à 30 %. */
export const stickyReactionCountsLimit = 480;
const maxNamesPerKind = 20;
/** Assez pour une vue pleine dont chaque identifiant a sa longueur maximale. */
export const stickyReactionCountsMessageLimit = 64 * 1024;

export const stickyReactionsSchema = `
  CREATE TABLE IF NOT EXISTS board_sticky_reactions (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    created_revision INTEGER NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN (${kinds.map(kind => `'${kind}'`).join(', ')})),
    PRIMARY KEY (board_id, object_id, created_revision, user_id, kind),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS board_sticky_reactions_end_incarnation
  AFTER UPDATE OF deleted, created_revision, payload ON board_objects
  WHEN EXISTS (SELECT 1 FROM board_sticky_reactions r WHERE r.board_id = OLD.board_id AND r.object_id = OLD.id)
    AND (NEW.deleted <> 0 OR NEW.created_revision <> OLD.created_revision OR json_extract(NEW.payload, '$.type') IS NOT 'sticky')
  BEGIN
    DELETE FROM board_sticky_reactions WHERE board_id = OLD.board_id AND object_id = OLD.id;
  END;
`;

export function stickyReactionInput(input) {
  if (!input || typeof input !== 'object' || Object.keys(input).length !== 3 || !kinds.includes(input.kind)
    || typeof input.present !== 'boolean' || !Number.isSafeInteger(input.createdRevision)) {
    throw invalid('Réaction du post-it invalide.');
  }
  return { kind: input.kind, present: input.present, createdRevision: input.createdRevision };
}

export function stickyReactionToggleInput(input) {
  const { kind, observedRevision } = input;
  if (Object.keys(input).length !== 2 || !kinds.includes(kind) || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
    throw invalid('Réaction du post-it invalide.');
  }
  return { kind, observedRevision };
}

/** Noms demandés dans l’adresse : `1` pour toutes les réactions, ou une seule d’entre elles. */
export function stickyReactionNamesInput(value) {
  if (value === null) return false;
  if (value === '1') return true;
  if (kinds.includes(value)) return value;
  throw invalid('Noms des réactions invalides.');
}

export function stickyReactionCountsInput(input) {
  const { watchId, objectIds, observedRevision } = input;
  if (Object.keys(input).length !== 4 || !Array.isArray(objectIds) || objectIds.length > stickyReactionCountsLimit
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0) throw invalid('Vue des réactions invalide.');
  const ids = new Set(objectIds.map(id => identifier(id)));
  if (ids.size !== objectIds.length) throw invalid('Un post-it ne peut apparaître qu’une fois dans cette vue.');
  return { watchId: identifier(watchId), objectIds: ids, observedRevision };
}

export function createStickyReactions(db, { namesAvailable = true } = {}) {
  const counts = db.prepare(`SELECT kind, COUNT(*) AS count, MAX(user_id = ?) AS mine FROM board_sticky_reactions
    WHERE board_id = ? AND object_id = ? AND created_revision = ? GROUP BY kind ORDER BY kind`);
  // Les autres personnes qui peuvent encore retirer leur réaction, en nombre borné : le compte dit combien manquent.
  const names = db.prepare(`SELECT kind, name FROM (
      SELECT r.kind, u.name, ROW_NUMBER() OVER (PARTITION BY r.kind ORDER BY u.name COLLATE NOCASE, u.id) AS position
      FROM board_sticky_reactions r JOIN users u ON u.id = r.user_id
        JOIN board_members m ON m.board_id = r.board_id AND m.user_id = r.user_id AND m.role <> 'viewer'
      WHERE r.board_id = :boardId AND r.object_id = :objectId AND r.created_revision = :createdRevision AND r.user_id <> :userId
        AND (:kind IS NULL OR r.kind = :kind)
        AND NOT EXISTS (SELECT 1 FROM scim_directory_users s WHERE s.user_id = r.user_id AND s.active = 0)
    ) WHERE position <= ${maxNamesPerKind} ORDER BY kind, position`);
  const anonymousObjects = createAnonymousObjects(db);
  const item = db.prepare(`SELECT 1 FROM board_sticky_reactions
    WHERE board_id = ? AND object_id = ? AND created_revision = ? AND user_id = ? AND kind = ?`);
  const insert = db.prepare(`INSERT INTO board_sticky_reactions (board_id, object_id, created_revision, user_id, kind)
    VALUES (?, ?, ?, ?, ?)`);
  const remove = db.prepare(`DELETE FROM board_sticky_reactions
    WHERE board_id = ? AND object_id = ? AND created_revision = ? AND user_id = ? AND kind = ?`);
  // Ordre imposé : sinon SQLite lit tout le tableau, puis cherche chaque post-it dans la liste demandée.
  const countsForView = db.prepare(`SELECT n.id, r.kind, COUNT(*) AS count, MAX(r.user_id = :userId) AS mine
    FROM json_each(:ids) requested
    CROSS JOIN board_objects n ON n.board_id = :boardId AND n.id = requested.value
      AND n.deleted = 0 AND n.created_revision <= :revision
    CROSS JOIN board_sticky_reactions r ON r.board_id = n.board_id AND r.object_id = n.id AND r.created_revision = n.created_revision
    WHERE json_extract(n.payload, '$.type') = 'sticky'
      AND NOT EXISTS (SELECT 1 FROM board_synced_copies c
        WHERE c.board_id = n.board_id AND c.id = n.id AND c.revision = n.created_revision)
    GROUP BY n.id, r.kind ORDER BY n.id, r.kind`);

  /** `named` : `true` pour les personnes de chaque réaction, ou une seule réaction. */
  function read(boardId, objectId, createdRevision, userId, writable, named = false) {
    // Sur un post-it révélé sans auteur, qui n’a pas réagi désignerait qui l’a écrit : les nombres restent, pas les noms.
    const namesHidden = Boolean(named && anonymousObjects.has(boardId, objectId));
    const people = named && !namesHidden
      ? names.all({ boardId, objectId, createdRevision, userId, kind: named === true ? null : named }) : [];
    const reactions = counts.all(userId, boardId, objectId, createdRevision)
      .filter(({ kind }) => typeof named === 'boolean' || kind === named).map(({ kind, count, mine }) => ({
        kind, count, ...((writable || named) && { mine: Boolean(mine) }),
        ...(named && { names: people.filter(person => person.kind === kind).map(person => person.name) }),
      }));
    return { createdRevision, writable, reactions, ...(namesHidden && { namesHidden }) };
  }

  function write(boardId, objectId, createdRevision, userId, kind, present) {
    const key = [boardId, objectId, createdRevision, userId, kind];
    if (!present) return remove.run(...key).changes === 1;
    if (item.get(...key)) return false;
    const total = counts.all(userId, boardId, objectId, createdRevision).reduce((sum, { count }) => sum + count, 0);
    if (total >= maxReactionsPerNote) throw new RequestError(409, 'sticky_reactions_full', 'Ce post-it a atteint sa limite de réactions.');
    insert.run(...key);
    return true;
  }

  function toggle(boardId, objectId, createdRevision, userId, kind) {
    const present = !item.get(boardId, objectId, createdRevision, userId, kind);
    write(boardId, objectId, createdRevision, userId, kind, present);
    return present;
  }

  function readView(boardId, objectIds, observedRevision, userId) {
    const groups = new Map();
    for (const { id, kind, count, mine } of countsForView.iterate({ ids: JSON.stringify([...objectIds]), boardId, revision: observedRevision, userId })) {
      if (!groups.has(id)) groups.set(id, { objectId: id, reactions: [] });
      groups.get(id).reactions.push({ kind, count, ...(mine && { mine: true }) });
    }
    return [...groups.values()];
  }

  return { namesAvailable, read, write, toggle, readView };
}
