const boardLimit = 500;
const known = new WeakMap();

/**
 * Objets nés d’une manche anonyme, d’après le journal. La table des attributions ne suffit pas : une version précédente
 * du serveur n’y range que les post-it. Les marques ne font que s’ajouter, donc chaque création ne se relit qu’une fois,
 * même lourde d’une image. Se lit hors de la transaction qui révèle : une marque annulée resterait connue.
 */
export function createAnonymousObjects(db) {
  if (known.has(db)) return known.get(db);
  const created = db.prepare(`SELECT marker.revision, CASE WHEN json_extract(creation.payload, '$.kind') = 'create'
      THEN json_extract(creation.payload, '$.object.id') END AS id
    FROM private_workshop_anonymous_operations marker
    JOIN board_operations creation ON creation.board_id = marker.board_id AND creation.revision = marker.revision
    WHERE marker.board_id = ? AND marker.revision > ? ORDER BY marker.revision`);
  const kept = db.prepare('SELECT 1 FROM board_anonymous_note_attributions WHERE board_id = ? AND object_id = ?');
  const boards = new Map();

  function journal(boardId) {
    const board = boards.get(boardId) ?? { through: 0, ids: new Set(), json: '[]' };
    boards.delete(boardId);
    boards.set(boardId, board);
    if (boards.size > boardLimit) boards.delete(boards.keys().next().value);
    const size = board.ids.size;
    for (const { revision, id } of created.iterate(boardId, board.through)) {
      if (id) board.ids.add(id);
      board.through = revision;
    }
    if (board.ids.size > size) board.json = JSON.stringify([...board.ids]);
    return board;
  }

  const objects = {
    /** Identifiants du journal, en JSON pour une requête qui y joint la table des attributions. */
    json: boardId => journal(boardId).json,
    has: (boardId, id) => Boolean(kept.get(boardId, id)) || journal(boardId).ids.has(id),
  };
  known.set(db, objects);
  return objects;
}
