import { createHash } from 'node:crypto';
import { orderGridCutObjects } from './board-grid-cut-order.mjs';
import { attachNativeGridAreas } from './board-native-grid-areas.mjs';
import { portableScene, portableSceneLimits } from './portable-scene.mjs';
import { identifier, invalid, RequestError, requireRecord, signature } from './validation.mjs';

// Pose d’un contenu entier dans un tableau, en une écriture et une annulation : zones, grilles, textes mis en forme,
// colonnes typées et images arrivent ensemble. Les opérations habituelles ne transportent ni les colonnes d’un tableau
// posé ailleurs, ni un lot de plusieurs images. Le journal garde chaque objet tel qu’il a été posé : l’annulation ne
// désigne que la pose et ne retire que ce qui n’a pas changé.
/** Les positions et les identifiants d’une copie prennent un peu plus de place que ceux du contenu enregistré. */
export const scenePlacementBodyLimit = portableSceneLimits.bytes + 256 * 1024;
/** Un envoi aux participants reste loin de la file au-delà de laquelle une connexion lente est coupée. */
const runBytes = 1024 * 1024;
/** Ce qu’un collage ordinaire ajoute sans condition : un contenu plus léger se pose même sur un tableau déjà lourd. */
const lightBytes = 512 * 1024;

const digest = value => createHash('sha256').update(signature(value)).digest('hex');
const operationId = (id, index) => index ? digest(['scene-placement', id, index]) : id;
const conflict = () => new RequestError(409, 'scene_placement_conflict', 'Cette tentative désigne une autre pose. Recommencez depuis la bibliothèque.');
const changed = () => new RequestError(409, 'scene_placement_changed', 'Ce contenu a changé depuis sa pose. Il reste sur le tableau.');
const referenced = () => new RequestError(409, 'scene_placement_referenced',
  'Quelqu’un a commenté, relié ou complété ce contenu depuis sa pose. Il reste sur le tableau.');
const invalidRemoval = () => invalid('La demande de retrait est invalide.');

const blank = value => value == null || value === '' || value === false || (Array.isArray(value) && !value.length);

const same = (before, after) => blank(before) && blank(after) || typeof before === 'number' && typeof after === 'number' && Math.abs(before - after) < 0.01
  || signature(before ?? null) === signature(after ?? null);

/**
 * Un réglage changé puis annulé revient vide, ou à sa valeur par défaut, au lieu d’absent. La page nomme ces valeurs (`restored`),
 * que seule elle connaît : elles ne comptent que pour un champ absent à la pose, et si le tableau les porte encore.
 * La hauteur d’un texte, elle, s’ajuste toute seule à son contenu.
 */
function unchanged(placed, current, restored = {}) {
  return Object.keys({ ...placed, ...current }).every(field => same(placed[field], current[field]) || field === 'h' && placed.type === 'text'
    || placed[field] === undefined && Object.hasOwn(restored, field) && same(restored[field], current[field]));
}

/** Ce qui accompagne un objet hors de lui : mise en forme, colonnes et cellules, fond d’un texte. */
const sidecars = ({ format, table, background }) => digest([format ?? null, table?.fields ?? null, table?.rowLayout ?? null, table?.format ?? null, background ?? null]);

function restoredInput(value = []) {
  if (!Array.isArray(value) || value.length > portableSceneLimits.objects || JSON.stringify(value).length > 256 * 1024) throw invalidRemoval();
  return new Map(value.map(entry => {
    const { objectId, fields, ...rest } = requireRecord(entry);
    if (Object.keys(rest).length) throw invalidRemoval();
    return [identifier(objectId), requireRecord(fields)];
  }));
}

export function scenePlacementInput(value) {
  const { action, id, draftScope, previousId, restored, scene, ...rest } = requireRecord(value);
  if (Object.keys(rest).length) throw invalid('La demande de pose est invalide.');
  const command = { action, id: identifier(id), draftScope: identifier(draftScope) };
  if (action === 'undo' && scene === undefined) return { ...command, previousId: identifier(previousId), restored: restoredInput(restored) };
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
  }) });
  if (gridAreas.some(({ objectId }) => areas.has(objectId))) throw invalid('Une zone en grille ne se place pas dans une autre zone.');
  const tables = new Map(tableFields.map(({ objectId, fields, rowLayout }) => [objectId, { fields, ...(rowLayout && { rowLayout }) }]));
  for (const { objectId, format } of tableTextFormats) tables.get(objectId).format = format;
  return {
    ...command, areas, tables, stickyTags,
    objects: attachNativeGridAreas(orderGridCutObjects(objects), gridAreas),
    formats: new Map(textFormats.map(({ objectId, format }) => [objectId, format])),
    backgrounds: new Map(textBackgrounds.map(({ objectId, color }) => [objectId, color])),
    gridIds: gridAreas.flatMap(({ objectId, noteIds }) => [objectId, ...noteIds]),
    digest: digest([scene, draftScope]),
  };
}

export function createScenePlacements({
  db, sceneLimit, transaction, requireBoard, requireWriteBoard, privateRound, statement, revisionTime, writeOperation, requireUnreferenced,
  areaHolds, withGridPermits, textFormats, tables, boardTags, requireTool,
}) {
  /** Ajouts d’autres gestes qui disparaîtraient avec leur objet : personne chargée d’une carte, notes de présentation d’une zone. */
  const attached = db.prepare(`SELECT 1 FROM board_card_assignees WHERE board_id = :boardId AND object_id IN (SELECT value FROM json_each(:targets))
    UNION ALL SELECT 1 FROM board_presenter_notes WHERE board_id = :boardId AND frame_id IN (SELECT value FROM json_each(:targets)) AND text IS NOT NULL LIMIT 1`);

  /** Une demande déjà refusée sous ce numéro n’a pas de contenu : elle ne désigne aucune pose. */
  function proofOf(row, id, action) {
    const { scenePlacement } = row?.payload ? JSON.parse(row.payload) : {};
    if (scenePlacement?.id !== id || scenePlacement.action !== action) throw conflict();
    return scenePlacement;
  }

  const receipt = (id, action, revision) => ({ id, action, revision });

  const currentSidecars = (boardId, object, generation) => sidecars({
    format: textFormats.read(boardId, object.id, generation),
    table: object.type === 'table' ? tables.read(boardId, object, generation) : undefined,
    background: statement.textBackgroundById.get(boardId, object.id, generation)?.color,
  });

  function requireSpace(boardId, objects) {
    const bytes = objects.reduce((total, object) => total + Buffer.byteLength(JSON.stringify(object)) + 1, 0);
    if (bytes > lightBytes && statement.attachmentPageSceneBytes.get(boardId).bytes + bytes > sceneLimit) {
      throw new RequestError(413, 'scene_placement_board_full', 'Ce contenu est trop lourd pour ce tableau, déjà bien rempli. Posez-le sur un autre tableau.');
    }
  }

  /** Écrit les opérations l’une après l’autre et rend ce que les participants doivent recevoir. */
  function writeAll(board, userId, gridIds, items) {
    const time = revisionTime();
    const areaMembers = new Map();
    const restoredFrameParents = new Set();
    const write = () => items.map(({ op, proof, permit, before, after }, index) => {
      const revision = board.revision + index + 1;
      const apply = () => {
        before?.();
        // La bibliothèque et l’historique de la page gardent le contenu : il ne chasse pas les objets que d’autres peuvent encore récupérer.
        writeOperation(board.id, userId, op, JSON.stringify({ ...op, scenePlacement: proof }), revision, time,
          { requireUnlocked: true, captureForRecovery: false, areaMembers, restoredFrameParents, previousBoardRevision: board.revision });
        if (op.object?.type === 'frame') restoredFrameParents.add(op.object.id);
        return after?.(revision);
      };
      const extra = permit ? textFormats.withPermit(board.id, op.object.id, apply) : apply();
      const { prototypeBranchVersion, ...published } = op;
      return { op: published, revision, userId, ...extra };
    });
    const commits = gridIds.length ? withGridPermits(board.id, gridIds, write) : write();
    if (commits.length) statement.updateRevision.run(commits.at(-1).revision, time, board.id);
    return commits;
  }

  function place(board, userId, { id, draftScope, objects, areas, formats, backgrounds, tables: layouts, stickyTags, gridIds, digest: requestDigest }) {
    const previous = statement.operationById.get(board.id, userId, id, draftScope, id);
    if (previous) {
      const proof = proofOf(previous, id, 'place');
      if (proof.request !== requestDigest) throw conflict();
      return { receipt: receipt(id, 'place', previous.revision + proof.size - 1), commits: [] };
    }
    // Rétablir une pose annulée remet les mêmes objets : comme après une suppression, aucun outil n’est demandé.
    if (objects.some(object => !statement.objectById.get(board.id, object.id))) requireTool(board.id, userId);
    requireSpace(board.id, objects);
    const tagged = boardTags.adopt(board.id, stickyTags);
    const commits = writeAll(board, userId, gridIds, objects.map((source, index) => {
      // La zone visée peut avoir bougé, disparu ou être verrouillée depuis : le contenu se pose alors à sa place, sans elle.
      const area = areas.get(source.id);
      const object = area && areaHolds(board.id, area, source) ? { ...source, frameParentId: area } : source;
      const format = formats.get(object.id);
      const table = layouts.get(object.id);
      const background = backgrounds.get(object.id);
      // Un objet reposé sous son identifiant remplace aussi ce que sa première version laisse dans la base.
      const previous = statement.objectById.get(board.id, object.id);
      const permit = Boolean(format || previous);
      return {
        op: { id: operationId(id, index), kind: 'create', object,
          ...(object.prototypeBranch?.andCheckboxId !== undefined && { prototypeBranchVersion: 2 }) },
        proof: { id, action: 'place', index, size: objects.length, sidecars: sidecars({ format, table, background }), ...(!index && { request: requestDigest, tags: tagged?.added }) },
        permit,
        // Supprimé entre-temps par quelqu’un, un tableau garde ses cellules le temps d’un retour : celles de la pose les remplacent.
        ...(previous && object.type === 'table' && { before: () => tables.remove(board.id, object.id, previous.created_revision) }),
        after: revision => {
          if (permit) textFormats.write(board.id, object.id, revision, format ?? null);
          const tableFields = table && tables.write(board.id, object, revision, table);
          if (background) statement.setTextBackground.run(board.id, object.id, revision, revision, background);
          return { ...(format && { textFormat: format }), ...(background && { textBackground: background }), ...(tableFields && { tableFields }), ...(table?.format && { tableTextFormat: table.format }) };
        },
      };
    }));
    return { receipt: receipt(id, 'place', commits.at(-1).revision), commits, boardTags: tagged?.registry };
  }

  function undo(board, userId, { id, draftScope, previousId, restored }) {
    const repeated = statement.operationById.get(board.id, userId, id, draftScope, id);
    if (repeated) {
      const proof = proofOf(repeated, id, 'undo');
      if (proof.placementId !== previousId) throw conflict();
      return { receipt: receipt(id, 'undo', repeated.revision + proof.size - 1), commits: [] };
    }
    const first = statement.operationById.get(board.id, userId, previousId, draftScope, previousId);
    const { size, tags = [] } = proofOf(first, previousId, 'place');
    const gridIds = [];
    const targets = [];
    for (let index = 0; index < size; index++) {
      const row = statement.operationAtRevision.get(board.id, first.revision + index);
      const placed = proofOf(row, previousId, 'place');
      if (row.user_id !== userId || placed.index !== index) throw conflict();
      const { object: source } = JSON.parse(row.payload);
      const objectId = source.id;
      const current = statement.objectById.get(board.id, objectId);
      // Déjà supprimé à la main : il ne reste rien à retirer.
      if (!current || current.deleted) continue;
      const object = JSON.parse(current.payload);
      if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de ce contenu est verrouillé.');
      const generation = current.created_revision;
      // Supprimé puis rendu par quelqu’un d’autre, il n’appartient plus à cette pose.
      const returned = generation !== first.revision + index && statement.operationAtRevision.get(board.id, generation)?.user_id !== userId;
      if (returned || !unchanged(source, object, restored.get(objectId)) || currentSidecars(board.id, object, generation) !== placed.sidecars) throw changed();
      if (object.gridArea) gridIds.push(objectId, ...object.gridArea.noteIds);
      targets.push({ object, generation });
    }
    if (attached.get({ boardId: board.id, targets: JSON.stringify(targets.map(({ object }) => object.id)) })) throw referenced();
    requireUnreferenced(board.id, targets, referenced);
    const commits = writeAll(board, userId, gridIds, targets.toReversed().map(({ object, generation }, index) => {
      // Mise en forme et colonnes partent avant l’objet : rien d’elles ne reste après lui.
      if (object.type === 'table') tables.remove(board.id, object.id, generation);
      else textFormats.write(board.id, object.id, generation, null);
      if (object.type === 'text') statement.clearTextBackground.run(board.id, object.id);
      return {
        op: { id: operationId(id, index), kind: 'delete', objectId: object.id, expectedCreatedRevision: generation },
        proof: { id, action: 'undo', index, size: targets.length, placementId: previousId },
      };
    }));
    // Une couleur arrivée avec ce contenu repart avec lui, sauf si un autre post-it la porte ou si quelqu’un l’a changée.
    return { receipt: receipt(id, 'undo', commits.at(-1)?.revision ?? board.revision), commits, boardTags: boardTags.apply(board.id, { expected: tags, next: [] }) };
  }

  return {
    /** Le droit d’écrire se vérifie avant de lire une demande de plusieurs mégaoctets, puis de nouveau pour l’appliquer. */
    authorize(boardId, userId, principal) {
      transaction(() => requireBoard(boardId, userId, principal), 'DEFERRED');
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
