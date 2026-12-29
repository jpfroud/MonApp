import { publishedTable } from './table-extras.mjs';
import { validateCardDependencyArchive } from './card-dependencies.mjs';
import { frameHierarchyLimits } from './frame-hierarchy.mjs';
import { normalizeMindMapArchive } from './mind-map.mjs';
import { canBePrototypeHotspot, detachUnavailablePrototypeBranch } from './prototype-targets.mjs';
import { boardObjectInput, detachVideoAttachment, isRecord, RequestError, stripCardAssignee } from './validation.mjs';

const lineTypes = new Set(['line', 'arrow', 'connector']);
const inlineImage = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/=]+$/iu;

function append(index, key, item) {
  const entries = index.get(key);
  if (entries) entries.push(item);
  else index.set(key, [item]);
}

function frameBranch(objects, frameId) {
  if (!Array.isArray(objects) || typeof frameId !== 'string') return null;
  const byId = new Map();
  const children = new Map();
  for (const object of objects) {
    if (!isRecord(object) || typeof object.id !== 'string' || byId.has(object.id)) return null;
    byId.set(object.id, object);
    if (typeof object.frameParentId === 'string') append(children, object.frameParentId, object);
  }
  const root = byId.get(frameId);
  if (root?.type !== 'frame') return null;

  const branch = new Map([[frameId, root]]);
  const pending = [{ object: root, depth: 0 }];
  for (const { object, depth } of pending) {
    const descendants = children.get(object.id);
    if (!descendants) continue;
    if (object.type !== 'frame' || depth >= frameHierarchyLimits.depth) return null;
    for (const child of descendants) {
      if (branch.has(child.id) || branch.size >= frameHierarchyLimits.members) return null;
      branch.set(child.id, child);
      pending.push({ object: child, depth: depth + 1 });
    }
  }
  return branch;
}

function removeLinesWithUnpublishedAnchors(branch) {
  const dependents = new Map();
  const excluded = [];
  for (const object of branch.values()) {
    if (!lineTypes.has(object.type)) continue;
    for (const target of [object.fromId, object.toId]) {
      if (target === undefined) continue;
      if (branch.has(target)) append(dependents, target, object.id);
      else excluded.push(object.id);
    }
  }
  for (const id of excluded) {
    if (!branch.delete(id)) continue;
    for (const dependent of dependents.get(id) ?? []) excluded.push(dependent);
  }
}

function portableFrameObject(source, branch, frameId) {
  const scoped = detachUnavailablePrototypeBranch(source, id => branch.get(id));
  const { url, linkUrl, groupId, fromId, toId, ...fields } = detachVideoAttachment(stripCardAssignee(scoped));
  if (fields.id === frameId) delete fields.frameParentId;
  if (fields.type === 'image' && typeof url === 'string' && inlineImage.test(url)) fields.url = url;
  if (lineTypes.has(fields.type)) {
    if (fromId !== undefined) fields.fromId = fromId;
    if (toId !== undefined) fields.toId = toId;
  }
  if (fields.prototypeTargetId !== undefined && (!canBePrototypeHotspot(fields)
    || (fields.prototypeTargetId !== null && branch.get(fields.prototypeTargetId)?.type !== 'frame'))) {
    delete fields.prototypeTargetId;
  }
  const portable = boardObjectInput(publishedTable(fields));
  if (portable.cardMirrorOf !== undefined) {
    const original = branch.get(portable.cardMirrorOf);
    if (original?.type !== 'card' || original.cardMirrorOf !== undefined) delete portable.cardMirrorOf;
  }
  return portable;
}

/** Return only a frame and its explicitly attached descendants in stable snapshot order. */
export function projectVersionEmbedFrame(objects, frameId) {
  const branch = frameBranch(objects, frameId);
  if (!branch) return null;
  removeLinesWithUnpublishedAnchors(branch);
  try {
    const projection = normalizeMindMapArchive(objects.filter(object => branch.has(object.id))
      .map(object => portableFrameObject(object, branch, frameId)));
    validateCardDependencyArchive(projection);
    return projection;
  } catch (error) {
    if (error instanceof RequestError) return null;
    throw error;
  }
}
