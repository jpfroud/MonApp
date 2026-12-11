export function isTextBackgroundColor(value) {
  return typeof value === 'string' && /^#[\da-f]{6}$/u.test(value);
}

export function isTextBackgroundTarget(object) {
  return object?.type === 'text' && object.w > 0 && object.h > 0 && object.opacity !== 0 && !object.groupId && !object.frameParentId
    && !object.prototypeTargetId && !object.prototypeBranch && !object.prototypeControl;
}
