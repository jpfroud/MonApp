export const imageSizeBatchType = 'op-batch-image-size';

export function isImageSizeTarget(object) {
  return object?.type === 'image' && !object.locked && object.opacity !== 0 && object.groupId == null && object.frameParentId == null
    && !object.rotation && !object.rotationActive && typeof object.url === 'string'
    && /^data:image\/(?:png|jpeg|gif|webp|avif);base64,/iu.test(object.url) && object.w > 0 && object.h > 0;
}

export function imageSizeWithinCanvas({ x, y, w, h }, limits) {
  return !limits || x >= -limits.width / 2 && y >= -limits.height / 2
    && x + w <= limits.width / 2 && y + h <= limits.height / 2;
}

export function proportionalImageSize(w, h, nextW, nextH) {
  if ([w, h, nextW, nextH].some(value => !Number.isFinite(value) || value <= 0 || value > 1e6)) return false;
  const expected = h * (nextW / w);
  return Number.isFinite(expected) && expected > 0 && Math.abs(expected - nextH) <= expected * 1e-10;
}
