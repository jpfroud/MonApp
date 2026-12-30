import { createHash, randomUUID } from 'node:crypto';
import { orderGridCutObjects } from './board-grid-cut-order.mjs';
import { attachNativeGridAreas, gridAreaIds } from './board-native-grid-areas.mjs';
import { drawingLookFields } from './drawing-looks.mjs';
import { portableScene, portableSceneLimits } from './portable-scene.mjs';
import { splitHighlights } from './board-text-highlights.mjs';
import { isPlainObject, largeSceneLimits, objectsApart, withoutArea } from './large-scene.mjs';
import { phrase } from './phrase.mjs';
import { leavesPlainly } from './scene-placement-sets.mjs';
import { shapeRotationDegrees } from './shape-rotation.mjs';
import { identifier, invalid, RequestError, requireRecord, signature } from './validation.mjs';

// Pose d’un contenu entier dans un tableau, en une écriture et une annulation : zones, grilles, textes mis en forme,
// colonnes typées et images arrivent ensemble. Les opérations habituelles ne transportent ni les colonnes d’un tableau
// posé ailleurs, ni un lot de plusieurs images. Le journal garde chaque objet tel qu’il a été posé : l’annulation ne
// désigne que la pose et ne retire que ce qui n’a pas changé.
/** Les positions et les identifiants d’une copie prennent un peu plus de place que ceux du contenu enregistré. */
export const scenePlacementBodyLimit = portableSceneLimits.bytes + 256 * 1024;
/** Un envoi aux participants reste loin de la file au-delà de laquelle une connexion lente est coupée. */
const runBytes = 1024 * 1024;
/**
 * Un tableau que sa page recevrait en plus de 8 Mio ne s’ouvrirait plus. Un contenu léger, de la taille d’un collage ordinaire,
 * se pose encore un peu au-delà de la limite des contenus lourds.
 */
const lightScene = Object.freeze({ bytes: 512 * 1024, boardLimit: 7 * 1024 * 1024 });

/** Objets retenus par un commentaire, un lien ou une note au-delà desquels une pose ne se retire plus en partie. */
const mostKept = 20;

const tooManyApart = () => new RequestError(413, 'scene_placement_too_many', phrase('Au-delà de {ordinary} objets, un contenu réunit jusqu’à {apart} zones, tableaux, cartes, images et autres objets particuliers.', largeSceneLimits));

const hash = text => createHash('sha256').update(text).digest('hex');
const digest = value => hash(signature(value));
/** Seule la première opération porte le numéro de la demande. Celui des autres reste imprévisible : réservé d’avance, il ferait échouer l’écriture. */
const operationId = (id, index) => index ? randomUUID() : id;
const conflict = () => new RequestError(409, 'scene_placement_conflict', 'Cette tentative désigne une autre pose. Recommencez depuis la bibliothèque.');
const changed = () => new RequestError(409, 'scene_placement_changed', 'Ce contenu a changé depuis sa pose. Il reste sur le tableau.');
const referenced = () => new RequestError(409, 'scene_placement_referenced',
  'Quelqu’un a commenté, relié ou complété ce contenu depuis sa pose. Il reste sur le tableau.');
const votedOn = () => new RequestError(409, 'scene_placement_referenced', 'Ce contenu fait partie du vote en cours. Terminez le vote avant de le retirer.');
const invalidRemoval = () => invalid('La demande de retrait est invalide.');

/** Ce que la page peut déclarer remis à sa valeur par défaut : une apparence ou une place, jamais ce que quelqu’un a écrit. */
const looks = new Set(['color', 'fill', 'stroke', 'strokeWidth', 'opacity', 'textColor', 'fontSize', 'fontWeight', 'fontStyle', 'textAlign', 'shape', 'rotation', 'turned',
  'layer', 'points', 'lineRoute', 'lineAnchors', 'linePattern', 'lineStartArrow', 'lineEndArrow', 'labelPosition', ...drawingLookFields]);
/** État d’une carte qui n’en porte pas. */
const cardDefaults = { cardStatus: 'todo', cardPriority: 'normal' };

const blank = value => value == null || value === '' || value === false || (Array.isArray(value) && !value.length);

// Un tracé ou une image pèse des centaines de kilo-octets : le texte brut, bien plus vite comparé, suffit presque toujours.
const same = (before, after) => before === after || blank(before) && blank(after)
  || typeof before === 'number' && typeof after === 'number' && Math.abs(before - after) < 0.01
  || JSON.stringify(before) === JSON.stringify(after) || signature(before ?? null) === signature(after ?? null);

/** La hauteur d’un texte s’ajuste toute seule à son contenu ; pivoté, il garde son bord supérieur en place et se décale d’autant. */
function fitted(text, h) {
  const radians = shapeRotationDegrees(text) * Math.PI / 180;
  const shift = (h - text.h) / 2;
  return { ...text, h, x: text.x - Math.sin(radians) * shift, y: text.y + (Math.cos(radians) - 1) * shift };
}

/**
 * Un réglage changé puis annulé revient vide, ou à sa valeur par défaut, au lieu d’absent. La page nomme ces valeurs (`restored`),
 * que seule elle connaît : elles ne comptent que pour un champ absent à la pose, et si le tableau les porte encore.
 */
function unchanged(source, current, declared) {
  const placed = source.type === 'text' ? fitted(source, current.h) : source;
  const restored = { ...cardDefaults, ...declared };
  return Object.keys({ ...placed, ...current }).every(field => same(placed[field], current[field])
    || placed[field] === undefined && Object.hasOwn(restored, field) && same(restored[field], current[field]));
}

/** Ce qui accompagne un objet hors de lui : mise en forme, colonnes et cellules, fond d’un texte. */
const sidecars = ({ format, table, background }) => digest([format ?? null, table?.fields ?? null, table?.rowLayout ?? null, table?.format ?? null, background ?? null]);

function restoredInput(value = []) {
  if (!Array.isArray(value) || value.length > largeSceneLimits.objects || JSON.stringify(value).length > 256 * 1024) throw invalidRemoval();
  return new Map(value.map(entry => {
    const { objectId, fields, ...rest } = requireRecord(entry);
    if (Object.keys(rest).length) throw invalidRemoval();
    return [identifier(objectId), Object.fromEntries(Object.entries(requireRecord(fields)).filter(([field]) => looks.has(field)))];
  }));
}

export function scenePlacementInput(value) {
  const { action, id, draftScope, previousId, restored, keepChanged, scene, ...rest } = requireRecord(value);
  if (Object.keys(rest).length) throw invalid('La demande de pose est invalide.');
  const command = { action, id: identifier(id), draftScope: identifier(draftScope) };
  if (keepChanged !== undefined && (action !== 'undo' || keepChanged !== true)) throw invalidRemoval();
  if (action === 'undo' && scene === undefined) return { ...command, previousId: identifier(previousId), restored: restoredInput(restored), keepChanged: keepChanged === true };
  if (action !== 'place' || previousId !== undefined || restored !== undefined) throw invalid('La demande de pose est invalide.');

  const { objects: received, ...extras } = requireRecord(scene);
  if (!Array.isArray(received)) throw invalid('Un contenu réunit au moins un objet.');
  const ids = new Set(received.map(object => object?.id));
  // Seul lien admis avec le tableau d’arrivée : la zone où le contenu est déposé.
  const areas = new Map();
  const { objects, textFormats, gridAreas, tableFields, tableTextFormats, stickyTags, textBackgrounds } = portableScene({ ...extras, objects: received.map(object => {
    if (object?.frameParentId == null || ids.has(object.frameParentId)) return object;
    const { frameParentId, ...free } = object;
    areas.set(object.id, identifier(frameParentId));
    return free;
  }) }, largeSceneLimits.objects);
  if (objects.length > largeSceneLimits.ordinary && objectsApart(received, textFormats) > largeSceneLimits.apart) {
    throw tooManyApart();
  }
  if (gridAreas.some(({ objectId }) => areas.has(objectId))) throw invalid('Une zone en grille ne se place pas dans une autre zone.');
  const tables = new Map(tableFields.map(({ objectId, fields, rowLayout }) => [objectId, { fields, ...(rowLayout && { rowLayout }) }]));
  for (const { objectId, format } of tableTextFormats) tables.get(objectId).format = format;
  return {
    ...command, areas, tables, stickyTags,
    objects: attachNativeGridAreas(orderGridCutObjects(objects), gridAreas),
    formats: new Map(textFormats.map(({ objectId, format }) => [objectId, format])),
    backgrounds: new Map(textBackgrounds.map(({ objectId, color }) => [objectId, color])),
    gridIds: gridAreaIds(gridAreas, objects),
    // La page renvoie la même demande telle quelle, y compris pour rétablir : l’ordre des champs ne change pas.
    digest: hash(JSON.stringify([scene, draftScope])),
  };
}

export function createScenePlacements({
  db, sceneLimit, boardBytes, transaction, requireBoard, requireWriteBoard, privateRound, statement, revisionTime, writeOperation, requireUnreferenced, referencedAmong, inVote,
  areaHolds, withGridPermits, textFormats, tables, boardTags, requireTool, coverGuard, indexTexts, sets, hasCurtain, limitsTools, refusedWrite,
}) {
  /**
   * Ajouts d’autres gestes qui disparaîtraient avec leur objet : personne chargée d’une carte, notes de présentation d’une zone,
   * classement de quiz en cours, vue partagée d’un tableau.
   */
  const attached = db.prepare(`SELECT 1 FROM board_card_assignees WHERE board_id = :boardId AND object_id IN (SELECT value FROM json_each(:targets))
    UNION ALL SELECT 1 FROM board_presenter_notes WHERE board_id = :boardId AND frame_id IN (SELECT value FROM json_each(:targets)) AND text IS NOT NULL
    UNION ALL SELECT 1 FROM board_presentation_quizzes quiz LEFT JOIN board_presentation_quiz_rounds round
      ON round.board_id = quiz.board_id AND round.run_id = quiz.id
      WHERE quiz.board_id = :boardId AND quiz.status = 'draft'
        AND (quiz.final_frame_id IN (SELECT value FROM json_each(:targets)) OR round.frame_id IN (SELECT value FROM json_each(:targets)))
    UNION ALL SELECT 1 FROM board_table_shared_views shared JOIN board_objects object
      ON object.board_id = shared.board_id AND object.id = shared.object_id AND object.created_revision = shared.generation
      WHERE shared.board_id = :boardId AND shared.object_id IN (SELECT value FROM json_each(:targets)) AND shared.payload IS NOT NULL LIMIT 1`);

  /** Ce qu’un retrait relit : toute la pose, même pour une demande de quelques octets. */
  const weight = db.prepare('SELECT SUM(octet_length(payload)) AS bytes FROM board_operations WHERE board_id = ? AND revision BETWEEN ? AND ?');

  /** Toute la pose et ce que le tableau en garde, en quelques demandes, quel que soit le nombre d’objets. */
  const placedOperations = db.prepare('SELECT /* board ?0 */ revision, payload, user_id FROM board_operations WHERE board_id = ? AND revision BETWEEN ? AND ? ORDER BY revision');
  const presentObjects = db.prepare('SELECT id, payload, created_revision FROM board_objects WHERE board_id = ? AND id IN (SELECT value FROM json_each(?)) AND deleted = 0');
  const presentBackgrounds = db.prepare('SELECT object_id, generation, color FROM board_text_backgrounds WHERE board_id = ? AND object_id IN (SELECT value FROM json_each(?))');

  /** L’opération écrite sous ce numéro. Une demande déjà refusée n’a pas de contenu : elle ne désigne aucune pose. */
  function written(row, id, action) {
    const { scenePlacement: proof, object } = row?.payload ? JSON.parse(row.payload) : {};
    if (proof?.id !== id || proof.action !== action) throw conflict();
    return { proof, object };
  }

  /** Révision où la même personne a posé ici ce contenu exact, retiré depuis ; cet objet en était le premier. */
  function formerPlacement(boardId, userId, object, request) {
    const origin = object?.deleted ? statement.operationAtRevision.get(boardId, object.created_revision) : undefined;
    return origin?.user_id === userId && JSON.parse(origin.payload).scenePlacement?.request === request ? object.created_revision : undefined;
  }

  const receipt = (id, action, revision) => ({ id, action, revision });

  function currentSidecars(boardId, ids) {
    const formatOf = textFormats.several(boardId, ids);
    const backgrounds = new Map(presentBackgrounds.all(boardId, JSON.stringify(ids)).map(row => [`${row.generation} ${row.object_id}`, row.color]));
    return (object, generation) => sidecars({
      format: formatOf(object.id, generation),
      table: object.type === 'table' ? tables.read(boardId, object, generation) : undefined,
      background: backgrounds.get(`${generation} ${object.id}`),
    });
  }

  /** Les textes mis en forme et les colonnes voyagent avec les objets : ils comptent autant qu’eux. */
  function requireSpace(boardId, parts) {
    const bytes = parts.reduce((total, part) => total + Buffer.byteLength(JSON.stringify(part)) + 1, 0);
    if (boardBytes(boardId) + bytes > (bytes > lightScene.bytes ? sceneLimit : lightScene.boardLimit)) {
      throw new RequestError(413, 'scene_placement_board_full', 'Ce contenu est trop lourd pour ce tableau, déjà bien rempli. Posez-le sur un autre tableau.');
    }
  }

  /**
   * Écrit les opérations dans l’ordre et rend ce que les participants doivent recevoir. `plain` porte l’objet d’une opération sans contrôle
   * particulier : celles qui se suivent s’écrivent ensemble, avant la première qui en demande un.
   */
  function writeAll(board, userId, gridIds, items) {
    const time = revisionTime();
    const areaMembers = new Map();
    const restoredFrameParents = new Set();
    // Retirer un contenu est un seul geste : le rideau d’une étape masquée se vérifie une fois, à la fin.
    const curtain = coverGuard(board.id, userId);
    const newTexts = [];
    const leftTexts = [];
    const together = sets.begin({ boardId: board.id, userId, time, ids: items.flatMap(({ plain }) => plain ? [plain.id] : []), newTexts, leftTexts });
    const writeEach = () => items.map(({ op, proof, permit, plain, extras, verifiedRecovery = false, before, after }, index) => {
      const revision = board.revision + index + 1;
      if (plain) {
        together.add(op, JSON.stringify({ ...op, scenePlacement: proof }), revision, plain, extras);
        return { op, revision, userId, ...(extras?.format && { textFormat: extras.format }), ...(extras?.background && { textBackground: extras.background }) };
      }
      together.flush();
      const apply = () => {
        before?.();
        // La bibliothèque et l’historique de la page gardent le contenu : il ne chasse pas les objets que d’autres peuvent encore récupérer.
        writeOperation(board.id, userId, op, JSON.stringify({ ...op, scenePlacement: proof }), revision, time,
          { requireUnlocked: true, captureForRecovery: false, verifiedRecovery, formatFollows: permit, areaMembers, restoredFrameParents, previousBoardRevision: board.revision, coverGuard: curtain, newTexts, leftTexts });
        if (op.object?.type === 'frame') restoredFrameParents.add(op.object.id);
        return after?.(revision);
      };
      const extra = permit ? textFormats.withPermit(board.id, op.object.id, apply) : apply();
      const { prototypeBranchVersion, ...published } = op;
      return { op: published, revision, userId, ...extra };
    });
    const write = () => {
      try {
        const written = writeEach();
        together.flush();
        return written;
      } catch (error) { throw refusedWrite(error); }
    };
    const commits = gridIds.length ? withGridPermits(board.id, gridIds, write) : write();
    curtain?.check();
    indexTexts(board.id, newTexts, leftTexts);
    if (commits.length) statement.updateRevision.run(commits.at(-1).revision, time, board.id);
    return commits;
  }

  function place(board, userId, { id, draftScope, objects, areas, formats, backgrounds, tables: layouts, stickyTags, gridIds, digest: requestDigest }) {
    const previous = statement.operationById.get(board.id, userId, id, draftScope, id);
    if (previous) {
      const { proof } = written(previous, id, 'place');
      if (proof.request !== requestDigest) throw conflict();
      return { receipt: receipt(id, 'place', previous.revision + proof.size - 1), commits: [] };
    }
    // Rétablir une pose annulée remet le même contenu : comme après une suppression, aucun outil n’est demandé.
    const formerRows = sets.former(board.id, objects.map(object => object.id));
    const former = formerPlacement(board.id, userId, formerRows.get(objects[0].id), requestDigest);
    if (former === undefined) requireTool(board.id, userId);
    requireSpace(board.id, [...objects, ...formats.values(), ...layouts.values()]);
    const tagged = boardTags.adopt(board.id, stickyTags);
    // Une étape masquée ou des outils retirés se vérifient objet par objet.
    const simple = !hasCurtain(board.id) && !limitsTools(board.id, userId);
    // Une pose annulée ne laisse rien derrière elle : ses objets reviennent ensemble, sauf ceux auxquels quelqu’un a touché depuis.
    const isFormer = (id, index) => former !== undefined && formerRows.get(id)?.deleted === 1 && formerRows.get(id).created_revision === former + index;
    const back = simple ? objects.flatMap(({ id }, index) => isFormer(id, index) ? [id] : []) : [];
    const awaited = back.length ? sets.awaited(board.id, back) : new Set();
    const returning = new Set(back.filter(id => !awaited.has(id)));
    const ranks = new Map(objects.map(({ id }, index) => [id, index]));
    /** Une zone qui entre dans une autre déjà là change la profondeur de tout ce qu’elle porte : cela se vérifie objet par objet. */
    const entering = index => {
      for (let at = index; at !== undefined; at = ranks.get(objects[at].frameParentId)) if (areas.has(objects[at].id)) return true;
      return false;
    };
    /** Sans rapport avec le reste du tableau, ou dans une zone de cette pose, libre et déjà écrite. */
    const isPlain = (object, index) => {
      if (object.frameParentId == null) return isPlainObject(object);
      const parent = ranks.get(object.frameParentId);
      return parent < index && !objects[parent].locked && !entering(parent) && isPlainObject(withoutArea(object));
    };
    /** Un format sans surlignage, écrit pour ce texte : rien d’autre qu’une ligne à poser. */
    const plainFormat = (format, { text = '' }) => !format || format.label?.basis === text.replace(/\r\n?/gu, '\n') && !splitHighlights(format).marks.length;
    const items = objects.map((source, index) => {
      // La zone visée peut avoir bougé, disparu ou être verrouillée depuis : le contenu se pose alors à sa place, sans elle.
      const area = areas.get(source.id);
      const object = area && areaHolds(board.id, area, source) ? { ...source, frameParentId: area } : source;
      const format = formats.get(object.id);
      const table = layouts.get(object.id);
      const background = backgrounds.get(object.id);
      // Un objet reposé sous son identifiant remplace aussi ce que sa première version laisse dans la base.
      const previous = formerRows.get(object.id);
      const permit = Boolean(format || previous);
      return {
        op: { id: operationId(id, index), kind: 'create', object,
          ...(object.prototypeBranch?.andCheckboxId !== undefined && { prototypeBranchVersion: 2 }) },
        proof: { id, action: 'place', index, size: objects.length, sidecars: sidecars({ format, table, background }), ...(!index && { request: requestDigest, tags: tagged?.added }) },
        permit,
        ...(simple && (!previous || returning.has(object.id)) && !table && plainFormat(format, object) && isPlain(object, index) && { plain: object, extras: {
          returning: returning.has(object.id), format, background,
          ...(background && { after: revision => statement.setTextBackground.run(board.id, object.id, revision, revision, background) }),
        } }),
        // Ses cartes synchronisées peuvent revenir après elle si c’est bien cette carte, et non une autre arrivée depuis sous son identifiant.
        verifiedRecovery: object.type === 'card' && previous?.created_revision === former + index,
        // Supprimé entre-temps par quelqu’un, un tableau garde ses cellules le temps d’un retour : celles de la pose les remplacent.
        ...(previous && object.type === 'table' && { before: () => tables.remove(board.id, object.id, previous.created_revision) }),
        after: revision => {
          if (permit) textFormats.write(board.id, object.id, revision, format ?? null);
          const tableFields = table && tables.write(board.id, object, revision, table);
          if (background) statement.setTextBackground.run(board.id, object.id, revision, revision, background);
          return { ...(format && { textFormat: format }), ...(background && { textBackground: background }), ...(tableFields && { tableFields }), ...(table?.format && { tableTextFormat: table.format }) };
        },
      };
    });
    // Compté sur ce qui va s’écrire : identifiants déjà pris, étape masquée et outils réservés compris. Un rétablissement ne se refuse pas.
    if (former === undefined && objects.length > largeSceneLimits.ordinary && items.filter(({ plain }) => !plain).length > largeSceneLimits.apart) throw simple ? tooManyApart()
      : new RequestError(413, 'scene_placement_too_many', phrase('Ce tableau a une étape masquée ou des outils réservés : posez-y jusqu’à {ordinary} objets à la fois.', largeSceneLimits));
    const commits = writeAll(board, userId, gridIds, items);
    return { receipt: receipt(id, 'place', commits.at(-1).revision), commits, boardTags: tagged?.registry };
  }

  /**
   * Laisser un objet laisse aussi ce sans quoi il se déferait : sa zone, son nœud parent, ce qu’il relie, son groupe, et toute la grille
   * dont il est. `kept` reçoit leurs identifiants.
   */
  function withCompany(targets, kept) {
    const byId = new Map(targets.map(({ object }) => [object.id, object]));
    const grids = new Set(targets.flatMap(({ object }) => object.gridArea ? [object.id] : []));
    const together = Map.groupBy(targets.flatMap(({ object }) => [...object.groupId ? [[`groupe ${object.groupId}`, object.id]] : [],
      ...grids.has(object.frameParentId) ? [[`grille ${object.frameParentId}`, object.id]] : []]), ([name]) => name);
    const waiting = [...kept];
    const keep = id => { if (byId.has(id) && !kept.has(id)) { kept.add(id); waiting.push(id); } };
    while (waiting.length) {
      const object = byId.get(waiting.pop());
      if (!object) continue;
      const { prototypeBranch: branch } = object;
      for (const id of [object.frameParentId, object.mindMapParentId, object.fromId, object.toId, object.cardMirrorOf, object.prototypeTargetId,
        branch?.checkboxId, branch?.andCheckboxId, branch?.checkedTargetId, branch?.uncheckedTargetId]) keep(id);
      for (const name of [`groupe ${object.groupId}`, `grille ${object.id}`, `grille ${object.frameParentId}`]) for (const [, id] of together.get(name) ?? []) keep(id);
    }
  }

  /** Ceux de ces objets que `refuses` retient, trouvés par moitiés ; au-delà de vingt, la pose est trop reprise pour s’annuler en partie. */
  function refusedAmong(targets, refuses, found = new Set()) {
    if (!targets.length || !refuses(targets)) return found;
    if (targets.length === 1) {
      if (found.size === mostKept) throw referenced();
      return found.add(targets[0].object.id);
    }
    const middle = targets.length >> 1;
    refusedAmong(targets.slice(0, middle), refuses, found);
    return refusedAmong(targets.slice(middle), refuses, found);
  }

  function undo(board, userId, { id, draftScope, previousId, restored, keepChanged }) {
    const repeated = statement.operationById.get(board.id, userId, id, draftScope, id);
    if (repeated) {
      const { proof } = written(repeated, id, 'undo');
      if (proof.placementId !== previousId) throw conflict();
      return { receipt: { ...receipt(id, 'undo', repeated.revision + proof.size - 1), ...(proof.kept && { kept: proof.kept }) }, commits: [] };
    }
    const first = statement.operationById.get(board.id, userId, previousId, draftScope, previousId);
    const { proof: { size, tags = [] } } = written(first, previousId, 'place');
    const rows = placedOperations.all(board.id, first.revision, first.revision + size - 1);
    const placements = Array.from({ length: size }, (_, index) => {
      const { proof: placed, object: source } = written(rows[index], previousId, 'place');
      if (rows[index].user_id !== userId || placed.index !== index) throw conflict();
      return { placed, source };
    });
    const ids = placements.map(({ source }) => source.id);
    const present = new Map(presentObjects.all(board.id, JSON.stringify(ids)).map(row => [row.id, row]));
    const sidecarsOf = currentSidecars(board.id, ids);
    let targets = [];
    const kept = new Set();
    for (const [index, { placed, source }] of placements.entries()) {
      const objectId = source.id;
      const current = present.get(objectId);
      // Déjà supprimé à la main : il ne reste rien à retirer.
      if (!current) continue;
      const object = JSON.parse(current.payload);
      if (object.locked && !keepChanged) throw new RequestError(409, 'object_locked', 'Un objet de ce contenu est verrouillé.');
      const generation = current.created_revision;
      // Supprimé puis rendu par quelqu’un d’autre, il n’appartient plus à cette pose.
      const returned = generation !== first.revision + index && statement.operationAtRevision.get(board.id, generation)?.user_id !== userId;
      if (object.locked || returned || !unchanged(source, object, restored.get(objectId)) || sidecarsOf(object, generation) !== placed.sidecars) {
        if (!keepChanged) throw changed();
        kept.add(objectId);
      }
      targets.push({ object, generation });
    }
    const all = targets;
    const complete = some => {
      if (attached.get({ boardId: board.id, targets: JSON.stringify(some.map(({ object }) => object.id)) })) throw referenced();
      requireUnreferenced(board.id, some, referenced, all);
    };
    if (keepChanged) {
      const refuses = some => { try { complete(some); return false; } catch (error) { if (error.code !== 'scene_placement_referenced') throw error; return true; } };
      const free = () => targets.filter(({ object }) => !kept.has(object.id));
      const linked = referencedAmong(board.id, free(), all);
      if (linked.size > mostKept) throw referenced();
      for (const id of linked) kept.add(id);
      for (const id of refusedAmong(free(), refuses)) kept.add(id);
      withCompany(targets, kept);
      targets = targets.filter(({ object }) => !kept.has(object.id));
      if (!targets.length && kept.size) throw changed();
    }
    if (attached.get({ boardId: board.id, targets: JSON.stringify(targets.map(({ object }) => object.id)) })) throw referenced();
    requireUnreferenced(board.id, targets, referenced);
    // Un bulletin est secret : tout objet du vote en cours est refusé de même, qu’il ait reçu des voix ou non.
    if (inVote(board.id, targets.map(({ object }) => object.id))) throw votedOn();
    const objects = targets.map(({ object }) => object);
    const gridIds = gridAreaIds(objects.flatMap(object => object.gridArea ? [{ objectId: object.id }] : []), objects);
    // Mise en forme et colonnes partent avant l’objet : rien d’elles ne reste après lui.
    textFormats.clear(board.id, targets.filter(({ object }) => object.type !== 'table').map(({ object, generation }) => ({ objectId: object.id, generation })));
    sets.clearBackgrounds(board.id, objects.flatMap(object => object.type === 'text' ? [object.id] : []));
    const commented = sets.commented(board.id, objects.map(object => object.id));
    const simple = !hasCurtain(board.id);
    const commits = writeAll(board, userId, gridIds, targets.toReversed().map(({ object, generation }, index) => {
      if (object.type === 'table') tables.remove(board.id, object.id, generation);
      return {
        ...(simple && !commented.has(object.id) && leavesPlainly(object) && { plain: object }),
        op: { id: operationId(id, index), kind: 'delete', objectId: object.id, expectedCreatedRevision: generation },
        proof: { id, action: 'undo', index, size: targets.length, placementId: previousId, ...(!index && kept.size && { kept: kept.size }) },
      };
    }));
    // Une couleur arrivée avec ce contenu repart avec lui, sauf si un autre post-it la porte ou si quelqu’un l’a changée.
    const registry = boardTags.apply(board.id, { expected: tags, next: [] });
    return { receipt: { ...receipt(id, 'undo', commits.at(-1)?.revision ?? board.revision), ...(kept.size && { kept: kept.size }) }, commits, boardTags: registry };
  }

  return {
    /** Le droit d’écrire se vérifie avant de lire une demande de plusieurs mégaoctets, puis de nouveau pour l’appliquer. */
    authorize(boardId, userId, principal) {
      transaction(() => requireBoard(boardId, userId, principal), 'DEFERRED');
    },
    /** Ce que la demande fait relire, en octets, à compter avant de l’accepter ; zéro si elle doit être refusée ou répétée. */
    rereads(boardId, userId, { action, id, draftScope, previousId }, principal) {
      if (action !== 'undo') return 0;
      return transaction(() => {
        requireBoard(boardId, userId, principal);
        if (statement.operationById.get(boardId, userId, id, draftScope, id)) return 0;
        const first = statement.operationById.get(boardId, userId, previousId, draftScope, previousId);
        const proof = first?.payload && JSON.parse(first.payload).scenePlacement;
        return proof?.size ? weight.get(boardId, first.revision, first.revision + proof.size - 1).bytes ?? 0 : 0;
      }, 'DEFERRED');
    },
    change(boardId, userId, command, principal) {
      return transaction(() => {
        const board = requireWriteBoard(boardId, userId, command.draftScope, principal);
        if (privateRound(boardId)) {
          throw new RequestError(409, 'scene_placement_private_round', 'Attendez la fin du mode privé pour poser ou retirer un contenu.');
        }
        return command.action === 'place' ? place(board, userId, command) : undo(board, userId, command);
      });
    },
  };
}

/** Découpe une pose en envois successifs ; un tableau aux cellules mises en forme part seul, avec ses formats. */
export function scenePlacementRuns(commits) {
  const runs = [];
  let open;
  for (const { textFormat, tableTextFormat, ...commit } of commits) {
    if (tableTextFormat) {
      runs.push({ commits: [commit], tableTextFormat });
      open = undefined;
      continue;
    }
    const bytes = JSON.stringify(commit).length;
    if (!open || open.bytes + bytes > runBytes) runs.push(open = { commits: [], formats: [], bytes: 0 });
    open.commits.push(commit);
    open.bytes += bytes;
    if (textFormat) open.formats.push({ objectId: commit.op.object.id, format: textFormat });
  }
  return runs;
}
