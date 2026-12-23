import { fitsOnCanvas } from './canvas-area.mjs';

export const imageSizeBatchType = 'op-batch-image-size';

export function isImageSizeTarget(object) {
  return object?.type === 'image' && !object.locked && object.opacity !== 0 && object.groupId == null
    && !object.rotation && !object.rotationActive && typeof object.url === 'string'
    && /^data:image\/(?:png|jpeg|gif|webp|avif);base64,/iu.test(object.url) && object.w > 0 && object.h > 0;
}

export function imageSizeWithinCanvas(image, limits) {
  return fitsOnCanvas(limits, image);
}

export function proportionalImageSize(w, h, nextW, nextH) {
  if ([w, h, nextW, nextH].some(value => !Number.isFinite(value) || value <= 0 || value > 1e6)) return false;
  const expected = h * (nextW / w);
  return Number.isFinite(expected) && expected > 0 && Math.abs(expected - nextH) <= expected * 1e-10;
}
