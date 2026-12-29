/**
 * Un tableau en préparation reste caché (`archived` = 2) jusqu’à sa publication. Celui-ci n’a pas de ligne dans board_batch_import_stages : une
 * version antérieure ne le voit pas, ne le compte pas et ne le montre à personne. Ce qu’un arrêt a laissé se retire ici, par petites parts.
 * Il sert aussi à tenir la recherche d’un import par lot à l’écart du tableau préparé, que l’ancienne version sait reprendre ou effacer.
 */
/** Une part se prépare en moins d’une seconde. Bien au-delà, plus personne ne s’occupe de ce tableau, même si l’heure de deux pods diffère. */
const quietMs = 10 * 60 * 1000;
const partRows = 256;
/** La recherche des restes parcourt tous les tableaux : rarement, sauf s’il y en a. */
const lookMs = 30 * 1000;
const forsaken = new Date(0).toISOString();

export function createHiddenBoards(db, { transaction, now = Date.now, removeIndex, report = error => console.error('Canevif import cleanup:', error.code ?? error.name) }) {
  const statement = Object.fromEntries(Object.entries({
    touch: 'UPDATE boards SET updated_at = ? WHERE id = ? AND archived = 2',
    count: 'SELECT count(*) AS total FROM board_objects WHERE board_id = ? AND deleted = 0',
    left: `SELECT id FROM boards b WHERE archived = 2 AND updated_at <= ?
      AND NOT EXISTS (SELECT 1 FROM board_batch_import_stage_boards s WHERE s.board_id = b.id) ORDER BY updated_at, id LIMIT 1 OFFSET ?`,
    objects: 'SELECT id FROM board_objects WHERE board_id = ? ORDER BY id LIMIT ?',
    indexed: 'SELECT source_id AS id FROM library_search_documents WHERE board_id = ? ORDER BY source_id LIMIT ?',
    // Une mise en forme protège son objet : elle part d’abord.
    texts: 'DELETE FROM board_rich_text WHERE board_id = ? AND object_id IN (SELECT value FROM json_each(?))',
    cells: 'DELETE FROM board_rich_table_cells WHERE board_id = ? AND object_id IN (SELECT value FROM json_each(?))',
    remove: 'DELETE FROM board_objects WHERE board_id = ? AND id IN (SELECT value FROM json_each(?))',
    discard: 'DELETE FROM boards WHERE id = ? AND archived = 2',
  }).map(([name, sql]) => [name, db.prepare(sql)]));
  let nextLook = 0;

  const due = skip => statement.left.get(new Date(now() - quietMs).toISOString(), skip)?.id;
  function prunePart(skip) {
    const id = due(skip);
    if (!id) return false;
    const objects = statement.objects.all(id, partRows).map(row => row.id);
    const ids = JSON.stringify(objects);
    const indexed = statement.indexed.all(id, partRows).map(row => row.id);
    if (indexed.length) removeIndex(id, indexed);
    if (objects.length) for (const name of ['texts', 'cells', 'remove']) statement[name].run(id, ids);
    if (objects.length < partRows && indexed.length < partRows) statement.discard.run(id);
    return true;
  }
  return {
    /** Dit que la préparation avance ; faux si elle n’existe plus. */
    touch: id => statement.touch.run(new Date(now()).toISOString(), id).changes === 1,
    /** Plus personne ne s’en occupe : au prochain ménage. */
    forsake(id) {
      statement.touch.run(forsaken, id);
      nextLook = 0;
    },
    exceeds: (id, limit) => statement.objects.all(id, limit + 1).length > limit,
    complete: (id, total) => statement.count.get(id).total === total,
    discard: id => statement.discard.run(id),
    /** Une part de ménage ; un reste que rien ne retire n’arrête pas les suivants. */
    prune() {
      if (now() < nextLook) return false;
      for (let skip = 0; due(skip); skip++) {
        try { return transaction(() => prunePart(skip)); } catch (error) { report(error); }
      }
      nextLook = now() + lookMs;
      return false;
    },
  };
}
