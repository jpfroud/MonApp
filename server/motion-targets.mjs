import { lockedObjectSql, wantedObjectsSql } from './object-holds.mjs';

/** Un objet inchangé se relit quand même de temps en temps ; au-delà, son geste attend. */
const factLifetime = 5000;
/** Tant que le tableau change, un objet ne se relit pas à chaque envoi. */
const rereadInterval = 250;
/** Caractères relus par seconde, d’avance au plus une seconde : pour un tableau, puis pour tout le serveur. Des photos pèsent des mégaoctets. */
const boardCharactersPerSecond = 8 * 1024 * 1024;
const serverCharactersPerSecond = 24 * 1024 * 1024;
/** Un choix plus lourd ne se montre qu’à l’enregistrement. */
const reviewedCharacterLimit = 16 * 1024 * 1024;
/** Les objets légers se relisent ensemble ; une image se relit seule, si le crédit le permet encore. */
const lightBytes = 16 * 1024;
const readTogether = 200;
const everyBoard = Symbol('tous les tableaux');
const postponed = Symbol('relecture remise');

/** Lectures permises : le crédit se rend avec le temps, et une lecture trop lourde se paie sur les suivantes. */
function createCredit() {
  const credits = new Map();
  const left = (payer, rate, time) => {
    const known = credits.get(payer);
    const amount = known ? Math.min(rate, known.amount + (time - known.at) * rate / 1000) : rate;
    credits.set(payer, { amount, at: time });
    return amount;
  };
  return {
    open: (boardId, time) => left(everyBoard, serverCharactersPerSecond, time) > 0 && left(boardId, boardCharactersPerSecond, time) > 0,
    spend(boardId, characters) { for (const payer of [everyBoard, boardId]) credits.get(payer).amount -= characters; },
    prune(time) { for (const [payer, { at }] of credits) if (time - at > 60_000) credits.delete(payer); },
  };
}

/**
 * Objets dont le déplacement peut se montrer avant son enregistrement. À chaque envoi se relisent dans la base la manche privée, l’étape
 * masquée, la suppression et le verrou d’animation. Ce que dit l’objet lui-même se garde tant que son tableau ne change pas, quel que soit
 * le geste qui le demande : relâcher et reprendre ne coûte aucune relecture. `visitor` : le geste vient d’un visiteur, limité aux objets
 * qu’il peut déplacer. Un seul objet refusé retient tout le geste, comme son enregistrement.
 */
export function createMotionTargets(db, { privateRoundActive, linkedCopy, curtain, visitorMoves, visitorCarried = () => false }) {
  const read = db.prepare('SELECT payload, created_revision AS generation FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0');
  // La taille d’un texte se lit sans lire le texte.
  const readLight = db.prepare(`SELECT id, CASE WHEN octet_length(payload) <= ${lightBytes} THEN payload END AS payload, created_revision AS generation
    FROM board_objects WHERE board_id = ? AND deleted = 0 AND id IN (SELECT value FROM json_each(?))`);
  const revisions = db.prepare('SELECT revision FROM boards WHERE id = ?');
  // L’index des objets visibles répond sans lire leur contenu.
  const present = db.prepare(`SELECT wanted.id FROM ${wantedObjectsSql} WHERE EXISTS (SELECT 1 FROM board_objects AS object INDEXED BY board_objects_visible
      WHERE object.board_id = :boardId AND object.created_revision = wanted.generation AND object.id = wanted.id AND object.deleted = 0)
    AND NOT ${lockedObjectSql}`);
  const credit = createCredit();
  const boards = new Map();
  let prunedAt = 0;

  function prune(time) {
    if (time - prunedAt < 1000) return;
    prunedAt = time;
    credit.prune(time);
    for (const [boardId, facts] of boards) {
      for (const [id, { usedAt }] of facts) if (time - usedAt > 2 * factLifetime) facts.delete(id);
      if (!facts.size) boards.delete(boardId);
    }
  }

  /**
   * Ce que l’on sait d’un objet, sans son image. Lève `postponed` quand il faudrait le relire et que le crédit manque.
   * `strict` : une étape est masquée, une place d’avant la dernière écriture ne suffit plus.
   */
  const factsOf = boardId => {
    if (!boards.has(boardId)) boards.set(boardId, new Map());
    return boards.get(boardId);
  };
  const holds = (known, revision, time, strict) => {
    const age = known ? time - known.readAt : Infinity;
    return Boolean(known) && (known.revision === revision ? age < factLifetime : !strict && age < rereadInterval);
  };
  function keep(boardId, id, row, revision, time) {
    const characters = row?.payload.length ?? 0;
    credit.spend(boardId, characters);
    const object = row && JSON.parse(row.payload);
    if (object) delete object.url;
    const fact = { object, generation: row?.generation, characters, revision, readAt: time, usedAt: time };
    factsOf(boardId).set(id, fact);
    return fact;
  }
  /** Relit ensemble les objets légers qui en ont besoin, tant que le crédit dure ; les autres se liront un par un. */
  function readFacts(boardId, ids, revision, time, strict) {
    const facts = factsOf(boardId);
    const due = ids.filter(id => !holds(facts.get(id), revision, time, strict));
    for (let from = 0; from < due.length && credit.open(boardId, time); from += readTogether) {
      const part = due.slice(from, from + readTogether);
      const rows = new Map(readLight.all(boardId, JSON.stringify(part)).map(row => [row.id, row]));
      for (const id of part) if (rows.get(id)?.payload !== null) keep(boardId, id, rows.get(id), revision, time);
    }
  }
  function factOf(boardId, id, revision, time, strict) {
    const known = factsOf(boardId).get(id);
    const age = known ? time - known.readAt : Infinity;
    if (holds(known, revision, time, strict)) {
      known.usedAt = time;
      return known;
    }
    if (!credit.open(boardId, time)) {
      if (strict || age >= factLifetime) throw postponed;
      known.usedAt = time;
      return known;
    }
    return keep(boardId, id, read.get(boardId, id), revision, time);
  }

  /** Les objets toujours là, visibles et sans verrou, parmi ceux dont la création est connue. */
  function freeOf(boardId, asked) {
    const wanted = [...asked].flatMap(([id, generation]) => generation === undefined ? [] : [{ id, generation }]);
    return { asked, found: new Set(wanted.length ? present.all({ boardId, wanted: JSON.stringify(wanted) }).map(({ id }) => id) : []) };
  }

  function movable(boardId, stream, factFor) {
    let characters = 0;
    const free = [], carried = [];
    for (const id of stream.ids) {
      const fact = factFor(id);
      const { object, generation } = fact;
      characters += fact.characters;
      if (!object || object.locked || characters > reviewedCharacterLimit) return false;
      if (!stream.visitor) continue;
      fact.visitor ??= visitorMoves(boardId, object) && !linkedCopy(boardId, id, generation);
      if (!fact.visitor) return false;
      fact.carried ??= visitorCarried(boardId, object);
      if (fact.carried) carried.push(object);
      else if (object.type === 'frame') free.push(object);
    }
    if (carried.length) {
      // Tout glisse du même pas : ni tour, ni taille, ni place propre à chacun.
      if (stream.kind !== 'at') return false;
      const moving = new Set(stream.ids);
      return carried.every(object => object.gridArea ? free.some(area => area.x <= object.x && area.y <= object.y
        && area.x + area.w >= object.x + object.w && area.y + area.h >= object.y + object.h) : moving.has(object.frameParentId));
    }
    return true;
  }

  /** `objectIds` : tout ce qui bouge en ce moment dans ce tableau. La réponse vaut pour un seul passage, sans attente entre deux gestes. */
  return (boardId, objectIds) => {
    if (privateRoundActive(boardId)) return () => false;
    const revision = revisions.get(boardId)?.revision;
    let covered;
    let free;
    let begun = false;
    const begin = time => {
      begun = true;
      prune(time);
      covered = curtain(boardId);
      readFacts(boardId, [...new Set(objectIds)], revision, time, Boolean(covered));
    };
    const isFree = (ids, factFor) => {
      free ??= freeOf(boardId, new Map([...new Set(objectIds)].map(id => [id, boards.get(boardId)?.get(id)?.generation])));
      const later = ids.filter(id => free.asked.get(id) !== factFor(id).generation);
      const alone = later.length ? freeOf(boardId, new Map(later.map(id => [id, factFor(id).generation]))) : undefined;
      return ids.every(id => (free.asked.get(id) === factFor(id).generation ? free : alone).found.has(id));
    };
    return (stream, time) => {
      try {
        if (!begun) begin(time);
        const factFor = id => factOf(boardId, id, revision, time, Boolean(covered));
        if (!movable(boardId, stream, factFor)) return false;
        if (!isFree(stream.ids, factFor)) return false;
        return !covered || !stream.ids.some(id => covered(id, id => factFor(id).object));
      } catch (error) {
        if (error === postponed) return false;
        throw error;
      }
    };
  };
}
