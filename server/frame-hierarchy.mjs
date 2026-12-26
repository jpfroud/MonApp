import { heldColumns } from './planner.mjs';
import { invalid, RequestError } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const frameHierarchyLimits = Object.freeze({ depth: 12, members: 600 });

/** Zones à présenter une à une : ni une zone contenue dans une autre, ni une colonne de planificateur. */
export function frameRootFrames(objects) {
  const frames = objects.filter(object => object.type === 'frame');
  const columns = heldColumns(frames);
  if (!columns.size && !frames.some(frame => frame.frameParentId != null)) return frames;
  const ids = new Set(frames.map(frame => frame.id));
  return frames.filter(frame => !columns.has(frame.id)).filter(frame => frame.frameParentId == null || frame.frameParentId === frame.id || !ids.has(frame.frameParentId));
}

const parentId = "json_extract(payload, '$.frameParentId')";
const groupId = "json_extract(payload, '$.groupId')";
const withParent = "deleted = 0 AND json_type(payload, '$.frameParentId') = 'text'";
const inGroup = "deleted = 0 AND json_type(payload, '$.groupId') = 'text'";
const childIndex = 'board_objects_frame_children';
const groupIndex = 'board_objects_frame_move_groups';

export const frameHierarchySchema = `
  CREATE INDEX IF NOT EXISTS ${childIndex} ON board_objects(board_id, ${parentId}) WHERE ${withParent};
  CREATE INDEX IF NOT EXISTS ${groupIndex} ON board_objects(board_id, ${groupId}) WHERE ${inGroup};
`;

const messages = new Map([
  ['frame_parent_unavailable', phrase('Cette zone n’est plus présente sur le tableau.')],
  ['frame_hierarchy_cycle', phrase('Une zone ne peut pas être placée dans son propre contenu.')],
  ['frame_hierarchy_depth', phrase('Les zones s’imbriquent sur {max} niveaux au plus.', { max: frameHierarchyLimits.depth })],
  ['frame_hierarchy_limit', phrase('Une zone et son contenu réunissent jusqu’à {max} objets.', { max: frameHierarchyLimits.members })],
  ['frame_has_children', phrase('Cette zone a encore du contenu. Choisissez de le garder ou de le supprimer avec elle.')],
  ['frame_move_incomplete', phrase('Le contenu de la zone a changé pendant le déplacement. Reprenez le geste.')],
]);

export const isFrameHierarchyRejection = code => messages.has(code);

export function frameHierarchyRejection(code) {
  const message = messages.get(code);
  return message ? new RequestError(409, code, message) : undefined;
}

function reject(code) { throw frameHierarchyRejection(code); }
function invalidArchive(code) { throw invalid(messages.get(code)); }

function requireUnlocked(object) {
  if (object.locked) throw new RequestError(409, 'object_locked', 'Déverrouillez la zone et les objets concernés.');
}

function branch(root, childrenOf, fail) {
  const queue = [{ object: root, depth: 0 }];
  const members = new Map([[root.id, root]]);
  for (const { object, depth } of queue) {
    if (object.type !== 'frame') continue;
    for (const child of childrenOf(object.id)) {
      if (members.has(child.id)) fail('frame_hierarchy_cycle');
      if (depth >= frameHierarchyLimits.depth) fail('frame_hierarchy_depth');
      if (members.size >= frameHierarchyLimits.members) fail('frame_hierarchy_limit');
      members.set(child.id, child);
      queue.push({ object: child, depth: depth + 1 });
    }
  }
  return { members, depth: queue.at(-1).depth };
}

export function validateFrameHierarchyArchive(objects) {
  if (!objects.some(object => object.frameParentId != null)) return;
  const byId = new Map(objects.map(object => [object.id, object]));
  if (byId.size !== objects.length) throw invalid('L’archive contient un identifiant d’objet en double.');
  const children = new Map();
  for (const object of objects) {
    if (object.frameParentId == null) continue;
    if (byId.get(object.frameParentId)?.type !== 'frame') invalidArchive('frame_parent_unavailable');
    const siblings = children.get(object.frameParentId);
    if (siblings) siblings.push(object);
    else children.set(object.frameParentId, [object]);
  }
  let visited = 0;
  for (const root of objects) {
    if (root.frameParentId != null) continue;
    visited += branch(root, id => children.get(id) ?? [], invalidArchive).members.size;
  }
  if (visited !== objects.length) invalidArchive('frame_hierarchy_cycle');
}

function keepsSize(object, patch) {
  return (patch.w ?? object.w) === object.w && (patch.h ?? object.h) === object.h;
}

/** Deux déplacements d’un même geste, à l’arrondi près. */
const sameStep = (from, to, object, patch) => ['x', 'y'].every(axis =>
  translates(object[axis], patch[axis] ?? object[axis], (to[axis] ?? from[axis]) - from[axis], from[axis]));

function translates(from, to, delta, anchor) {
  const target = from + delta;
  // The delta is recovered from another rounded sum in the same movement.
  const precision = 8 * Number.EPSILON * Math.max(1, Math.abs(from), Math.abs(target), Math.abs(delta), Math.abs(anchor));
  return Math.abs(to - target) <= precision;
}

export function createFrameHierarchy(db, getObjectRow) {
  const geometry = ['type', 'x', 'y', 'w', 'h', 'locked', 'groupId', 'frameParentId']
    .map(field => `json_extract(payload, '$.${field}') AS ${field}`).join(', ');
  const childRows = `FROM board_objects INDEXED BY ${childIndex}
    WHERE board_id = ? AND ${withParent} AND ${parentId} = ?`;
  const hasChildren = db.prepare(`SELECT 1 ${childRows} LIMIT 1`);
  const listChildren = db.prepare(`SELECT id, ${geometry} ${childRows} LIMIT ${frameHierarchyLimits.members}`);
  const areaChildren = db.prepare(`SELECT id, created_revision AS generation, ${geometry},
    json_extract(payload, '$.rotationActive') AS rotationActive, json_extract(payload, '$.turned') AS turned, json_type(payload, '$.gridArea') AS gridArea
    ${childRows} ORDER BY id LIMIT ${frameHierarchyLimits.members}`);
  const previewFields = ['type', 'x', 'y', 'w', 'h', 'layer'].map(field => `json_extract(payload, '$.${field}') AS ${field}`).join(', ');
  const previewChildren = db.prepare(`SELECT id, created_revision AS generation, ${previewFields}
    ${childRows} LIMIT ${frameHierarchyLimits.members}`);
  const gridChildren = db.prepare(`SELECT payload ${childRows} LIMIT ${frameHierarchyLimits.members}`);
  const otherChild = db.prepare(`SELECT 1 ${childRows} AND json_extract(payload, '$.type') <> 'sticky' LIMIT 1`);
  const listGroup = db.prepare(`SELECT id, ${geometry} FROM board_objects INDEXED BY ${groupIndex}
    WHERE board_id = ? AND ${inGroup} AND ${groupId} = ? LIMIT ${frameHierarchyLimits.members + 1}`);

  function liveFrame(boardId, id) {
    const row = getObjectRow(boardId, id);
    if (!row || row.deleted) return null;
    const object = JSON.parse(row.payload);
    return object.type === 'frame' ? object : null;
  }

  const readBranch = (boardId, root) => branch(root, id => listChildren.all(boardId, id), reject);
  function parentAreaDescendants(boardId, root) {
    const { members, depth } = branch(root, id => areaChildren.all(boardId, id), reject);
    if (depth >= frameHierarchyLimits.depth) reject('frame_hierarchy_depth');
    members.delete(root.id);
    return [...members.values()];
  }

  function requireWholeGroups(boardId, objects) {
    const selected = new Set(objects.map(({ id }) => id));
    for (const group of new Set(objects.map(({ groupId }) => groupId).filter(Boolean))) {
      if (listGroup.all(boardId, group).some(({ id }) => !selected.has(id))) {
        throw new RequestError(409, 'frame_layout_changed', 'La composition du groupe a changé. Sélectionnez de nouveau ses objets.');
      }
    }
  }

  function publishedDescendants(boardId, root) {
    const { members } = branch(root, id => previewChildren.all(boardId, id), reject);
    members.delete(root.id);
    return [...members.values()];
  }

  /** Ce que tient une zone en grille, contenu des zones posées sous ses post-it compris. */
  function gridContents(boardId, gridId) {
    const seen = new Set([gridId]);
    const read = id => gridChildren.all(boardId, id).map(({ payload }) => JSON.parse(payload));
    const members = read(gridId);
    for (const { id, type } of members) if (type === 'frame' && !seen.has(id)) {
      seen.add(id);
      members.push(...read(id));
    }
    return members;
  }

  const gridHoldsOthers = (boardId, gridId) => Boolean(otherChild.get(boardId, gridId));

  // `known` retient les membres de chaque zone racine pendant un même lot, pour ne les relire qu’une fois.
  function assign(boardId, object, nextParentId, known = new Map(), followsArea = false) {
    if (nextParentId == null && object.frameParentId == null) return;
    if (!followsArea) requireUnlocked(object);
    const single = object.type !== 'frame';
    if (single) known.forEach(members => members.delete(object.id));
    else known.clear();
    if (nextParentId == null) return;
    const seen = new Set([object.id]);
    let root;
    let distance = 0;
    for (let id = nextParentId; id != null; id = root.frameParentId) {
      if (seen.has(id)) reject('frame_hierarchy_cycle');
      if (++distance > frameHierarchyLimits.depth) reject('frame_hierarchy_depth');
      seen.add(id);
      root = liveFrame(boardId, id);
      if (!root) reject('frame_parent_unavailable');
      if (distance === 1) requireUnlocked(root);
    }
    const moving = readBranch(boardId, object);
    if (distance + moving.depth > frameHierarchyLimits.depth) reject('frame_hierarchy_depth');
    const members = known.get(root.id) ?? new Set(readBranch(boardId, root).members.keys());
    if (!members.has(object.id) && members.size + moving.members.size > frameHierarchyLimits.members) reject('frame_hierarchy_limit');
    if (single) known.set(root.id, members.add(object.id));
  }

  function validateLeafDrop(boardId, moves) {
    const { object: anchor, patch: anchorPatch } = moves[0];
    const dx = anchorPatch.x - anchor.x;
    const dy = anchorPatch.y - anchor.y;
    const rootsByParent = new Map();
    const counts = new Map();

    function rootFor(parentId) {
      if (parentId === null) return null;
      if (rootsByParent.has(parentId)) return rootsByParent.get(parentId);
      const seen = new Set();
      let root;
      for (let id = parentId; id != null; id = root.frameParentId) {
        if (seen.has(id)) reject('frame_hierarchy_cycle');
        if (seen.size >= frameHierarchyLimits.depth) reject('frame_hierarchy_depth');
        seen.add(id);
        const frame = liveFrame(boardId, id);
        if (!frame) reject('frame_parent_unavailable');
        root = frame;
      }
      rootsByParent.set(parentId, root);
      return root;
    }

    function changeCount(root, delta) {
      if (!root) return;
      const count = counts.get(root.id);
      if (count) count.delta += delta;
      else counts.set(root.id, { root, delta });
    }

    for (const { object, patch } of moves) {
      if (!translates(object.x, patch.x, dx, anchor.x) || !translates(object.y, patch.y, dy, anchor.y)) {
        throw invalid('Tous les objets du dépôt doivent parcourir la même distance.');
      }
      const previousParent = object.frameParentId ?? null;
      const { frameParentId } = patch;
      if (frameParentId === undefined) continue;
      const destination = frameParentId === null ? null : liveFrame(boardId, frameParentId);
      if (frameParentId !== null && !destination) reject('frame_parent_unavailable');
      if (destination) requireUnlocked(destination);
      changeCount(rootFor(previousParent), -1);
      changeCount(rootFor(frameParentId), 1);
    }
    requireWholeGroups(boardId, moves.map(({ object }) => object));
    for (const { root, delta } of counts.values()) {
      if (delta > 0 && readBranch(boardId, root).members.size + delta > frameHierarchyLimits.members) reject('frame_hierarchy_limit');
    }
  }

  function assertCanDelete(boardId, object) {
    if (object.type === 'frame' && hasChildren.get(boardId, object.id)) reject('frame_has_children');
  }

  /** `followers` reçoit les objets verrouillés que la zone emporte ; sans lui, leur présence fait refuser le déplacement. */
  function validateTranslation(boardId, object, patch, batchByObject, { membersMayLeave = false, followers } = {}) {
    if (object.type !== 'frame' || !keepsSize(object, patch)) return;
    const dx = (patch.x ?? object.x) - object.x;
    const dy = (patch.y ?? object.y) - object.y;
    if ((!dx && !dy) || !hasChildren.get(boardId, object.id)) return;
    if (!batchByObject?.has(object.id) || batchByObject.size > frameHierarchyLimits.members) reject('frame_move_incomplete');

    const { members } = readBranch(boardId, object);
    const groups = new Set();
    const leaving = new Set();
    // Le parcours visite chaque zone avant son contenu.
    for (const member of members.values()) {
      if (member.id !== object.id && (leaving.has(member.frameParentId) || membersMayLeave && leavesParent(member))) {
        leaving.add(member.id);
        continue;
      }
      checkMovement(member, member.id !== object.id);
      if (member.groupId) groups.add(member.groupId);
    }
    for (const group of groups) {
      for (const member of listGroup.all(boardId, group)) {
        if (!members.has(member.id)) checkMovement(member, false);
      }
    }

    function leavesParent(member) {
      const operation = batchByObject.get(member.id);
      return Boolean(operation?.expectedFrameLayout) && Object.hasOwn(operation.patch, 'frameParentId')
        && operation.patch.frameParentId !== member.frameParentId;
    }

    function checkMovement(member, preserveParent) {
      if (!preserveParent || !followers) requireUnlocked(member);
      const operation = batchByObject.get(member.id);
      if (!operation?.expectedFrameLayout) reject('frame_move_incomplete');
      const next = operation.patch;
      const changesParent = Object.hasOwn(next, 'frameParentId') && (member.frameParentId ?? null) !== next.frameParentId;
      const changesGroup = Object.hasOwn(next, 'groupId') && (member.groupId ?? null) !== next.groupId;
      if ((preserveParent && changesParent) || changesGroup || !keepsSize(member, next)
        || !translates(member.x, next.x ?? member.x, dx, object.x) || !translates(member.y, next.y ?? member.y, dy, object.y)) {
        reject('frame_move_incomplete');
      }
      if (member.locked) followers.add(member.id);
    }
  }

  return { assign, assertCanDelete, gridContents, gridHoldsOthers, parentAreaDescendants, publishedDescendants, requireWholeGroups, sameStep, validateLeafDrop, validateTranslation };
}
