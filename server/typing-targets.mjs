import { lockedObjectSql, wantedObjectsSql } from './object-holds.mjs';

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
export function createTypingTargets(db, { privateRoundActive, linkedCopies, linkedCopy, curtain, visitorWrites }) {
  const targets = db.prepare(`SELECT id, created_revision AS generation, json_extract(payload, '$.type') AS type,
    json_extract(payload, '$.locked') AS locked, json_extract(payload, '$.cardMirrorOf') AS mirror
    FROM board_objects WHERE board_id = ? AND deleted = 0 AND id IN (SELECT value FROM json_each(?))`);
  // Un verrou se cherche pour tous les objets écrits à la fois : une lecture par envoi, quel que soit le nombre de personnes.
  const held = db.prepare(`SELECT wanted.id FROM ${wantedObjectsSql} WHERE ${lockedObjectSql}`);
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
  /** `objectIds` : tout ce qui s’écrit en ce moment dans ce tableau. */
  return (boardId, objectIds) => {
    if (privateRoundActive(boardId)) return () => false;
    const hides = curtain(boardId);
    const time = performance.now();
    const facts = factsOf(boardId, time);
    const unread = [...new Set(objectIds)].filter(id => !facts.rows.has(id));
    if (unread.length) {
      for (const id of unread) facts.rows.set(id, undefined);
      for (const row of targets.all(boardId, JSON.stringify(unread))) facts.rows.set(row.id, row);
    }
    const wanted = [...new Set(objectIds)].flatMap(id => facts.rows.get(id) ? [{ id, generation: facts.rows.get(id).generation }] : []);
    const locked = new Set(wanted.length ? held.all({ boardId, wanted: JSON.stringify(wanted) }).map(({ id }) => id) : []);
    const linked = wanted.length > 0 && linkedCopies(boardId);
    return ({ objectId, cell, client }) => {
      const row = facts.rows.get(objectId);
      return Boolean(row) && writable.has(row.type) && !row.locked && !locked.has(objectId) && row.mirror === null && (row.type === 'table') === Boolean(cell)
        && !(linked && linkedCopy(boardId, objectId, row.generation)) && !hides?.(objectId)
        && (!client.visitor || visitorMayWrite(facts, boardId, objectId, row.generation, time));
    };
  };
}
