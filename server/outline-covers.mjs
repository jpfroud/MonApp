import { commentCurtain, curtainHolds } from './comment-curtains.mjs';
import { decodeCommentPoint } from './comment-places.mjs';
import { transactionState } from './database.mjs';
import { gridTitleBand } from './frame-appearance.mjs';
import { drawCurtains } from './outline-covered-view.mjs';
import { sketchStaysVisible } from './outline-sketches.mjs';
import { identifier, invalid, RequestError, requireRecord, signature } from './validation.mjs';
import { phrase } from './phrase.mjs';

const actions = new Set(['hide', 'reveal']);
/** Chaque écriture d’un participant et chaque lecture publique comparent le tableau à toutes les étapes masquées. */
export const hiddenStepLimit = 200;
/** Une grande copie se prépare en plusieurs fois : une étape masquée entre-temps y paraîtrait à découvert. */
export function requireNoNewCover(before, after) {
  const known = new Set(before);
  if (after.some(id => !known.has(id))) throw new RequestError(409, 'board_copy_step_hidden', 'Une étape a été masquée pendant la copie. Recommencez.');
}
/** Objets qu’une personne peut faire comparer chaque seconde en déplaçant des étapes masquées, gestes refusés compris. */
const comparedPerSecond = 40_000;
/** Ce qui place un objet ou dessine son contour : le changer peut l’ôter d’un rideau, l’y glisser, ou déplacer ce rideau. */
const placeFields = ['x', 'y', 'w', 'h', 'rotation', 'rotationActive', 'turned', 'type', 'shape', 'frameParentId', 'fromId', 'toId'];
/** Avec `shape`, ce qui donne sa hauteur au titre d’une grille, que le rideau couvre aussi. */
const titleFields = ['gridArea', 'fontSize', 'frameTitleHidden'];
/** Deux déplacements égaux ne diffèrent que d’un arrondi de calcul. */
const rounding = 1e-6;
const same = (object, next, field) => {
  const [former, value] = [object[field] ?? null, next[field] ?? null];
  return former === value || typeof former === 'object' && typeof value === 'object' && signature(former) === signature(value);
};
const stepHidden = message => new RequestError(409, 'presentation_outline_step_hidden', message);
const covered = () => stepHidden('Cet objet est sous une étape masquée. Une personne qui anime le tableau doit d’abord révéler l’étape.');

export function outlineCoverInput(value) {
  const { draftScope, objectId, generation, action } = requireRecord(value);
  if (Object.keys(value).length !== 4 || !Number.isSafeInteger(generation) || !actions.has(action)) {
    throw invalid('Masquage d’étape invalide.');
  }
  return { draftScope: identifier(draftScope), objectId: identifier(objectId), generation, action };
}

/**
 * Une étape masquée est un rideau commun à toutes les personnes du tableau, pas un droit d’accès : son contenu leur est toujours transmis.
 * `mayReveal` dit si une personne peut l’ouvrir. Pour les autres, aucun geste ne change ce qu’il cache.
 */
export function createOutlineCovers(db, { transaction, writeBoard, liveSteps, withoutLinkedCopies, saveOutline, mayReveal, recordEvent, readableElsewhere, coverChanged, announceRestored = () => {} }) {
  const hasCurtain = db.prepare(`SELECT 1 FROM board_presentation_outlines WHERE board_id = ? AND instr(steps, '"hidden":true')`);
  const facesCurtain = (boardId, userId) => Boolean(hasCurtain.get(boardId)) && !mayReveal(boardId, userId);
  // Sans le filtre des étapes présentables : grouper ou convertir l’objet ne doit pas ôter son cache.
  const hiddenSteps = (columns, deleted) => db.prepare(`SELECT item.id, item.created_revision AS generation, ${columns}
    FROM board_presentation_outlines outline
    JOIN json_each(outline.steps) rank ON json_extract(rank.value, '$.hidden')
    CROSS JOIN board_objects item ON item.board_id = outline.board_id AND item.id = json_extract(rank.value, '$.id')
      AND item.created_revision = json_extract(rank.value, '$.generation') AND item.deleted = ${deleted}
    WHERE outline.board_id = ? AND instr(outline.steps, '"hidden":true') ORDER BY rank.key`);
  const liveCovers = hiddenSteps('1 AS hidden', 0);
  // Sans l’image d’une étape, qui pèse jusqu’à 750 Ko : seul son contour compte ici.
  const coverObjects = hiddenSteps(`json_remove(item.payload, '$.url') AS payload`, 0);
  const deletedCovers = hiddenSteps(`json_extract(rank.value, '$.kind') AS kind, 1 AS hidden`, 1);
  const oneObject = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0');
  const allObjects = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND deleted = 0');
  const storedSteps = db.prepare('SELECT steps FROM board_presentation_outlines WHERE board_id = ?');
  // Tableaux dont une étape masquée est revenue : relevés par la transaction, retenus quand elle s’enregistre.
  const restoring = transactionState(db, () => new Set());
  const restored = new Set();
  const credits = new Map();
  const list = boardId => withoutLinkedCopies(boardId, liveCovers.all(boardId)).map(({ id, generation }) => ({ id, generation }));
  const readSteps = boardId => withoutLinkedCopies(boardId, coverObjects.all(boardId)).map(({ payload }) => JSON.parse(payload));
  const reader = boardId => id => {
    const row = oneObject.get(boardId, id);
    return row && JSON.parse(row.payload);
  };

  /**
   * Tout le tableau. Sa lecture coûte selon sa taille : elle se paie sur un crédit que le temps rend. Les visiteurs d’un tableau, sans
   * compte, partagent le même : ouvrir une visite de plus n’en donne pas d’autre.
   */
  function readBoard(boardId, userId) {
    const time = Date.now();
    const payer = userId ?? boardId;
    for (const [id, { at }] of credits) if (time - at > 60_000) credits.delete(id);
    const { left, at } = credits.get(payer) ?? { left: comparedPerSecond, at: time };
    const credit = Math.min(comparedPerSecond, left + (time - at) * comparedPerSecond / 1_000);
    if (credit <= 0) throw new RequestError(429, 'rate_limited', 'Trop de modifications groupées. Réessayez dans un instant.');
    const scene = new Map(allObjects.all(boardId).map(({ payload }) => { const object = JSON.parse(payload); return [object.id, object]; }));
    credits.set(payer, { left: credit - scene.size, at: time });
    return scene;
  }

  function requireRoom(boardId, message) {
    if (list(boardId).length >= hiddenStepLimit) {
      throw new RequestError(409, 'presentation_outline_hidden_limit', message);
    }
  }

  return {
    list,
    /** Vrai si un lecteur sans compte ne reçoit pas cet objet : sous une étape masquée, ou absent du tableau. */
    hides(boardId, objectId) {
      if (!hasCurtain.get(boardId)) return false;
      const read = reader(boardId);
      const object = read(objectId);
      return !object || drawCurtains(readSteps(boardId), read).hides(object);
    },
    /**
     * Comme `hides`, pour plusieurs objets : les étapes ne se lisent qu’une fois. Rien si aucune n’est masquée. Qui connaît déjà les
     * objets donne sa propre lecture, `from`.
     */
    curtain(boardId) {
      if (!hasCurtain.get(boardId)) return null;
      const read = reader(boardId);
      let source = read;
      const curtains = drawCurtains(readSteps(boardId), id => source(id));
      return (objectId, from = read) => {
        source = from;
        const object = source(objectId);
        return !object || curtains.hides(object);
      };
    },
    /** Vrai pour la place d’un fil, objet ou point du canevas, qu’une étape masquée cache. Rien si aucune n’est masquée. */
    placeCurtain(boardId) {
      if (!hasCurtain.get(boardId)) return null;
      const read = reader(boardId);
      const steps = readSteps(boardId);
      const curtains = drawCurtains(steps, read);
      const areas = steps.map(commentCurtain);
      return place => {
        const point = decodeCommentPoint(place);
        if (point) return areas.some(area => curtainHolds(area, point));
        const object = read(place);
        return Boolean(object) && curtains.hides(object);
      };
    },
    /** Étapes masquées dont l’objet est supprimé : le plan les garde, sans les montrer, pour le jour où l’on annule. */
    deleted: boardId => deletedCovers.all(boardId),
    /**
     * Masquer et révéler reviennent à qui peut ouvrir un rideau. Le geste d’une autre personne laisse caché ce qui l’était et visible
     * le reste : elle ne découvre rien, n’efface rien sans le voir, et peut toujours revenir en arrière. Rend de quoi surveiller une
     * écriture, ou rien si elle ne peut rien y changer. `watch` se demande avant chaque objet écrit, sans `object` s’il naît, sans `next`
     * s’il est supprimé ; `check` une fois à la fin, car une zone et son contenu bougent ensemble.
     *
     * Un visiteur, sans compte, ne change rien d’un objet caché, sauf sa place quand il suit l’étape ou la zone que l’on déplace : `watch` reçoit
     * alors aussi les écritures qui ne déplacent rien, et `formatted` quand la mise en forme, enregistrée à part, change avec elles.
     */
    guard(boardId, userId, patch) {
      const guest = userId === null;
      // Un lecteur sans compte ne lit l’étiquette d’une branche que si les deux bouts sont visibles : changer de parent peut la découvrir ou la cacher.
      const attaches = patch && Object.hasOwn(patch, 'mindMapParentId');
      if (!guest && patch && !attaches && ![...placeFields, ...titleFields, 'groupId'].some(field => Object.hasOwn(patch, field)) || !facesCurtain(boardId, userId)) return null;
      const read = reader(boardId);
      // Objets touchés, tels qu’ils étaient avant toute l’écriture : une étape intermédiaire ne compte jamais. Rien pour un objet né depuis.
      const former = new Map();
      let steps;
      let before;
      const formerly = readNow => drawCurtains(steps, id => former.has(id) ? former.get(id) : readNow(id));
      return {
        watch(object, next, formatted = false) {
          if (attaches && object?.mindMapBranchLabel && next && !same(object, next, 'mindMapParentId')) {
            const curtains = drawCurtains(readSteps(boardId), read);
            const [then, now] = [object, next].map(({ mindMapParentId: id }) => { const parent = id && read(id); return Boolean(parent && curtains.hides(parent)); });
            if (then !== now) throw stepHidden(then ? 'Ce geste découvrirait un contenu que le plan masque. Une personne qui anime le tableau doit d’abord révéler l’étape.' : 'Ce geste cacherait un contenu sous une étape masquée. Une personne qui anime le tableau doit d’abord révéler l’étape.');
          }
          const stays = object && next && placeFields.every(field => same(object, next, field));
          const regroups = object && next && !same(object, next, 'groupId');
          if (stays && !guest && !regroups && gridTitleBand(object) === gridTitleBand(next)) return;
          const { id } = object ?? next;
          if (!former.has(id)) former.set(id, object);
          if (!object) return;
          // Les étapes se lisent au premier objet qui change de place ou disparaît, avant son écriture : un texte seul n’en a pas besoin.
          if (!steps) {
            steps = readSteps(boardId);
            before = formerly(read);
          }
          if (regroups && before.hides(former.get(id) ?? object)) throw covered();
          if (guest && next && before.hides(former.get(id) ?? object)
            && (stays || formatted || Object.keys({ ...object, ...next }).some(field => !placeFields.includes(field) && !same(object, next, field)))) {
            throw covered();
          }
          if (next) return;
          if (before.has(id)) throw stepHidden('Cette étape est masquée. Une personne qui anime le tableau doit d’abord révéler l’étape.');
          if (former.get(id) && before.hides(former.get(id))) throw covered();
        },
        check() {
          if (!steps) return;
          const touched = [...former].flatMap(([id, object]) => object ? [{ object, current: read(id) }] : []);
          const after = drawCurtains(steps, read);
          // Rattaché à sa zone, un nœud de carte mentale resterait caché où qu’on l’emmène : il ne bouge qu’avec elle.
          for (const { object, current } of touched) {
            if (!current || object.mindMapParentId === undefined || !object.frameParentId || object.frameParentId !== current.frameParentId || !before.hides(object)) continue;
            const zone = read(object.frameParentId), origin = former.get(object.frameParentId) ?? zone;
            if (zone && ['x', 'y'].some(axis => Math.abs(current[axis] - object[axis] - zone[axis] + origin[axis]) > rounding)) throw covered();
          }
          if (guest) {
            const formerRead = id => former.has(id) ? former.get(id) : read(id);
            // Une étape emporte ce qu’elle porte ; une zone visible emporte aussi une liaison que seul son autre bout cache.
            const carriers = touched.flatMap(({ object, current }) => {
              const [x, y] = current ? [current.x - object.x, current.y - object.y] : [0, 0];
              const step = before.has(object.id);
              if (!x && !y || !step && (object.type !== 'frame' || before.hides(object))) return [];
              const { nested, holds } = drawCurtains([object], formerRead);
              return [{ x, y, carries: step ? holds : nested }];
            });
            for (const { object, current } of touched) {
              if (!current || !before.hides(object) || placeFields.every(field => same(object, current, field))) continue;
              const [x, y] = [current.x - object.x, current.y - object.y];
              if (!placeFields.slice(2).every(field => same(object, current, field)) || !before.has(object.id)
                && !carriers.some(step => Math.abs(step.x - x) <= rounding && Math.abs(step.y - y) <= rounding && step.carries(object))) throw covered();
            }
          }
          // Ce qui change l’état d’objets que l’on n’a pas touchés : une étape masquée qui a bougé, une zone cachée que l’on a détachée,
          // ou une liaison qui passe sous un rideau ou en sort en restant cachée par son bout, avec d’autres attachées à elle.
          const spreads = touched.some(({ object, current }) => before.has(object.id) || before.hides(object)
            && (object.type === 'frame' && (object.frameParentId ?? null) !== (current?.frameParentId ?? null)
              || current && after.hides(current) && before.covers(object) !== after.covers(current)));
          const scene = spreads && readBoard(boardId, userId);
          const readNow = scene ? id => scene.get(id) : read;
          const [then, now] = scene ? [formerly(readNow), drawCurtains(steps.flatMap(step => scene.get(step.id) ?? []), readNow)] : [before, after];
          const compared = scene ? [...scene.values()].flatMap(current => {
            const object = former.has(current.id) ? former.get(current.id) : current;
            return object ? [{ object, current }] : [];
          }) : touched;
          for (const { object, current } of compared) {
            if (!current) continue;
            const hidden = then.hides(object);
            if (now.hides(current) === hidden) continue;
            throw stepHidden(hidden ? 'Ce geste découvrirait un contenu que le plan masque. Une personne qui anime le tableau doit d’abord révéler l’étape.' : 'Ce geste cacherait un contenu sous une étape masquée. Une personne qui anime le tableau doit d’abord révéler l’étape.');
          }
        },
      };
    },
    /**
     * Un contenu supprimé sous un rideau, avec son étape ou sans elle, ne se récupère pas à découvert. `saved` est l’objet avant sa suppression,
     * `object` tel qu’il reviendrait ; `readFormer` rend un objet du tableau, ou ce qu’il était avant d’être supprimé.
     */
    requireRecoverable(boardId, userId, saved, object, readFormer) {
      if (!facesCurtain(boardId, userId)) return;
      const lost = deletedCovers.all(boardId).flatMap(({ id }) => readFormer(id) ?? []);
      const steps = readSteps(boardId);
      if (!drawCurtains([...steps, ...lost], readFormer).hides(saved) || drawCurtains(steps, reader(boardId)).hides(object)) return;
      throw stepHidden('Cet objet était masqué. Seules les personnes qui animent le tableau peuvent le récupérer.');
    },
    /**
     * Annuler une suppression ne révèle rien : l’objet rétabli reprend son étape masquée. Le rideau revient avec lui et peut cacher ce
     * que d’autres ont posé depuis : seule une personne qui peut l’ouvrir le remet.
     */
    restore(boardId, userId, objectId, formerGeneration, generation) {
      const stored = storedSteps.get(boardId)?.steps;
      if (!stored?.includes('"hidden":true')) return;
      const steps = JSON.parse(stored);
      const former = steps.find(step => step.id === objectId && step.generation === formerGeneration && step.hidden);
      if (!former) return;
      if (!mayReveal(boardId, userId)) throw stepHidden('Cette étape était masquée. Seules les personnes qui animent le tableau peuvent la rétablir.');
      requireRoom(boardId, phrase('Le plan masque déjà {max} étapes. Révélez-en une avant de rétablir celle-ci.', { max: hiddenStepLimit }));
      saveOutline(boardId, steps.map(step => step === former ? { ...step, generation } : step));
      restoring().add(boardId);
    },
    /** En fin de transaction : ce qu’il restera à retenir une fois qu’elle est enregistrée. */
    settle() {
      const boards = [...restoring()];
      return () => { for (const boardId of boards) { restored.add(boardId); announceRestored(boardId); } };
    },
    /** Étape revenue par un autre fil du serveur. */
    noteRestored(boardId) { restored.add(boardId); },
    /** Rideaux à annoncer avant les objets que l’on vient de rétablir ; rien si aucun n’en portait. */
    takeRestored(boardId) {
      return restored.delete(boardId) ? list(boardId) : undefined;
    },
    set(boardId, userId, { draftScope, objectId, generation, action }, principal, breakoutActive) {
      return transaction(() => {
        writeBoard(boardId, userId, draftScope, principal, breakoutActive);
        const steps = liveSteps(boardId);
        const target = steps.find(step => step.id === objectId && step.generation === generation);
        if (!target) {
          throw new RequestError(409, 'presentation_outline_object_changed', 'Cette étape ne fait plus partie du plan.');
        }
        const hidden = action === 'hide';
        const changed = Boolean(target.hidden) !== hidden;
        if (changed) {
          if (hidden && target.sketch) throw sketchStaysVisible();
          if (hidden) requireRoom(boardId, phrase('Le plan masque déjà {max} étapes. Révélez-en une avant de masquer celle-ci.', { max: hiddenStepLimit }));
          saveOutline(boardId, steps.map(step => step === target ? { ...step, hidden } : step));
          recordEvent(boardId, hidden ? 'board.outline_step.hidden' : 'board.outline_step.revealed', userId, { subjectId: objectId });
          coverChanged(boardId, objectId);
        }
        // Ce qui a été ouvert avant continue de montrer l’étape : la personne qui masque doit le savoir.
        return { changed, covers: list(boardId), ...(hidden && readableElsewhere(boardId) && { readableElsewhere: true }) };
      });
    },
  };
}
