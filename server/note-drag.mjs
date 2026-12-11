import { isShapeRotationTarget } from './shape-rotation.mjs';

export const noteDragBatchType = 'op-batch-duplicate-notes';

export function isDragCopySource(object, includeSimpleObjects = false) {
  const compatible = object?.type === 'sticky' || includeSimpleObjects && isShapeRotationTarget(object);
  return Boolean(compatible && !object.locked && object.opacity !== 0 && object.groupId == null && object.frameParentId == null
    && object.prototypeTargetId == null && object.prototypeBranch == null && object.prototypeControl === undefined
    && object.fromId === undefined && object.toId === undefined && !Object.hasOwn(object, 'mindMapParentId'));
}
