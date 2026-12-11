export const noteDragBatchType = 'op-batch-duplicate-notes';

export function isNoteDragSource(object) {
  return Boolean(object?.type === 'sticky' && !object.locked && object.opacity !== 0 && object.groupId == null && object.frameParentId == null
    && object.prototypeTargetId == null && object.prototypeBranch == null && object.prototypeControl === undefined
    && object.fromId === undefined && object.toId === undefined && !Object.hasOwn(object, 'mindMapParentId'));
}
