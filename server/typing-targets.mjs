const writable = new Set(['sticky', 'text', 'rect', 'ellipse', 'card', 'frame', 'line', 'arrow', 'connector', 'table']);

/**
 * Objets dont le texte en cours de frappe peut se montrer. Relu dans la base à chaque envoi : une manche privée, une étape masquée,
 * un verrou ou une suppression s’y lisent dès leur enregistrement, avant même que la salle l’apprenne.
 */
export function createTypingTargets(db, { privateRoundActive, linkedCopy, curtain }) {
  const target = db.prepare(`SELECT created_revision AS generation, json_extract(payload, '$.type') AS type,
    json_extract(payload, '$.locked') AS locked, json_extract(payload, '$.cardMirrorOf') AS mirror,
    EXISTS (SELECT 1 FROM board_facilitator_locks held WHERE held.board_id = board_objects.board_id AND held.object_id = board_objects.id) AS held
    FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0`);
  // Lire les étapes masquées coûte selon le poids de leurs images : elles ne se relisent qu’après une écriture, d’où qu’elle vienne.
  const written = db.prepare('SELECT total_changes() AS own, data_version AS others FROM pragma_data_version');
  const curtains = new Map();
  let last = '';
  function currentCurtain(boardId) {
    const { own, others } = written.get();
    const stamp = `${own}/${others}`;
    if (stamp !== last) curtains.clear();
    last = stamp;
    if (!curtains.has(boardId)) curtains.set(boardId, curtain(boardId));
    return curtains.get(boardId);
  }
  return boardId => {
    if (privateRoundActive(boardId)) return () => false;
    const hides = currentCurtain(boardId);
    return ({ objectId, cell }) => {
      const row = target.get(boardId, objectId);
      return Boolean(row) && writable.has(row.type) && !row.locked && !row.held && row.mirror === null && (row.type === 'table') === Boolean(cell)
        && !linkedCopy(boardId, objectId, row.generation) && !hides?.(objectId);
    };
  };
}
