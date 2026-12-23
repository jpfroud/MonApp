import { holdAtSql } from './object-holds.mjs';

/** Un objet inchangé se relit quand même de temps en temps ; au-delà, son geste attend. */
const factLifetime = 5000;
/** Tant que le tableau change, un objet ne se relit pas à chaque envoi. */
const rereadInterval = 250;
/** Caractères relus par seconde, d’avance au plus une seconde : pour un tableau, puis pour tout le serveur. Des photos pèsent des mégaoctets. */
const boardCharactersPerSecond = 8 * 1024 * 1024;
const serverCharactersPerSecond = 24 * 1024 * 1024;
/** Un choix plus lourd ne se montre qu’à l’enregistrement. */
const reviewedCharacterLimit = 16 * 1024 * 1024;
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
export function createMotionTargets(db, { privateRoundActive, linkedCopy, curtain, visitorMoves }) {
  const read = db.prepare('SELECT payload, created_revision AS generation FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0');
  const revisions = db.prepare('SELECT revision FROM boards WHERE id = ?');
  // L’index des objets visibles répond sans lire leur contenu.
  const present = db.prepare(`SELECT EXISTS (SELECT 1 FROM board_objects INDEXED BY board_objects_visible
      WHERE board_id = :boardId AND created_revision = :generation AND id = :id AND deleted = 0)
    AND NOT EXISTS (SELECT 1 FROM board_facilitator_locks WHERE board_id = :boardId AND object_id = :id)
    AND NOT ${holdAtSql} AS free`);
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
  function factOf(boardId, id, revision, time, strict) {
    let facts = boards.get(boardId);
    if (!facts) boards.set(boardId, facts = new Map());
    const known = facts.get(id);
    const age = known ? time - known.readAt : Infinity;
    if (known && (known.revision === revision ? age < factLifetime : !strict && age < rereadInterval)) {
      known.usedAt = time;
      return known;
    }
    if (!credit.open(boardId, time)) {
      if (strict || age >= factLifetime) throw postponed;
      known.usedAt = time;
      return known;
    }
    const row = read.get(boardId, id);
    const characters = row?.payload.length ?? 0;
    credit.spend(boardId, characters);
    const object = row && JSON.parse(row.payload);
    if (object) delete object.url;
    const fact = { object, generation: row?.generation, characters, revision, readAt: time, usedAt: time };
    facts.set(id, fact);
    return fact;
  }

  function movable(boardId, stream, factFor) {
    let characters = 0;
    for (const id of stream.ids) {
      const fact = factFor(id);
      const { object, generation } = fact;
      characters += fact.characters;
      if (!object || object.locked || characters > reviewedCharacterLimit) return false;
      if (!stream.visitor) continue;
      fact.visitor ??= visitorMoves(boardId, object) && !linkedCopy(boardId, id, generation);
      if (!fact.visitor) return false;
    }
    return true;
  }

  return boardId => {
    if (privateRoundActive(boardId)) return () => false;
    const revision = revisions.get(boardId)?.revision;
    return (stream, time) => {
      prune(time);
      try {
        const covered = curtain(boardId);
        const factFor = id => factOf(boardId, id, revision, time, Boolean(covered));
        if (!movable(boardId, stream, factFor)) return false;
        if (!stream.ids.every(id => present.get({ boardId, id, generation: factFor(id).generation }).free)) return false;
        return !covered || !stream.ids.some(id => covered(id, id => factFor(id).object));
      } catch (error) {
        if (error === postponed) return false;
        throw error;
      }
    };
  };
}
