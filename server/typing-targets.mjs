import { holdAtSql } from './object-holds.mjs';

const writable = new Set(['sticky', 'text', 'rect', 'ellipse', 'card', 'frame', 'line', 'arrow', 'connector', 'table']);

/** Même sans changement annoncé, un objet se relit de temps en temps. */
const factLifetime = 1000;
const verdictInterval = 250;

/**
 * Étapes masquées de chaque tableau. Les lire coûte selon le poids de leurs images : elles ne se relisent qu’après une écriture, d’où
 * qu’elle vienne.
 */
export function createCurtainReader(db, curtain) {
  const written = db.prepare('SELECT total_changes() AS own, data_version AS others FROM pragma_data_version');
  const curtains = new Map();
  let last = '';
  return boardId => {
    const { own, others } = written.get();
    const stamp = `${own}/${others}`;
    if (stamp !== last) curtains.clear();
    last = stamp;
    if (!curtains.has(boardId)) curtains.set(boardId, curtain(boardId));
    return curtains.get(boardId);
  };
}

/**
 * Objets dont le texte en cours de frappe peut se montrer. Relu dans la base à chaque envoi, et l’objet lui-même dès que le tableau
 * change : une manche privée, une étape masquée, un verrou ou une suppression s’y lisent dès leur enregistrement, avant même que la
 * salle l’apprenne. Un visiteur ne montre que les textes qu’il pourrait enregistrer.
 */
export function createTypingTargets(db, { privateRoundActive, linkedCopy, curtain, visitorWrites }) {
  const target = db.prepare(`SELECT created_revision AS generation, json_extract(payload, '$.type') AS type,
    json_extract(payload, '$.locked') AS locked, json_extract(payload, '$.cardMirrorOf') AS mirror
    FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0`);
  const held = db.prepare(`SELECT 1 FROM board_facilitator_locks WHERE board_id = :boardId AND object_id = :id
    UNION ALL SELECT 1 WHERE ${holdAtSql}`);
  const revisions = db.prepare('SELECT revision FROM boards WHERE id = ?');
  const boards = new Map();

  /** Ce que dit l’objet lui-même : relu dès que le tableau change, une seule fois pour toutes les personnes qui y écrivent. */
  function factsOf(boardId, time) {
    const revision = revisions.get(boardId)?.revision;
    let facts = boards.get(boardId);
    if (!facts || time - facts.at >= factLifetime) {
      for (const [id, { at }] of boards) if (time - at >= factLifetime) boards.delete(id);
      facts = undefined;
    }
    if (facts?.revision !== revision || !facts) boards.set(boardId, facts = { revision, at: time, rows: new Map(), verdicts: facts?.verdicts ?? new Map() });
    return facts;
  }
  /** Relire tout l’objet et sa mise en forme coûte plus cher : au plus une fois par intervalle, même si le tableau change sans arrêt. */
  function visitorMayWrite(facts, boardId, objectId, generation, time) {
    const known = facts.verdicts.get(objectId);
    if (known?.generation === generation && (known.revision === facts.revision || time - known.at < verdictInterval)) return known.writes;
    const writes = visitorWrites(boardId, objectId, generation);
    facts.verdicts.set(objectId, { generation, revision: facts.revision, at: time, writes });
    return writes;
  }
  return boardId => {
    if (privateRoundActive(boardId)) return () => false;
    const hides = curtain(boardId);
    const time = performance.now();
    const facts = factsOf(boardId, time);
    return ({ objectId, cell, client }) => {
      if (!facts.rows.has(objectId)) facts.rows.set(objectId, target.get(boardId, objectId));
      const row = facts.rows.get(objectId);
      return Boolean(row) && writable.has(row.type) && !row.locked && !held.get({ boardId, id: objectId, generation: row.generation }) && row.mirror === null && (row.type === 'table') === Boolean(cell)
        && !linkedCopy(boardId, objectId, row.generation) && !hides?.(objectId)
        && (!client.visitor || visitorMayWrite(facts, boardId, objectId, row.generation, time));
    };
  };
}
