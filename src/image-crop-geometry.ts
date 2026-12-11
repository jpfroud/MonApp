export type ImageCropRect = { left: number; top: number; width: number; height: number };
export type ImageCropHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';
type ImageBounds = Pick<ImageCropRect, 'width' | 'height'>;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export function isImageCropRect(rect: ImageCropRect, image: ImageBounds) {
  return [rect.left, rect.top, rect.width, rect.height, image.width, image.height].every(Number.isSafeInteger)
    && rect.left >= 0 && rect.top >= 0 && rect.width > 0 && rect.height > 0
    && rect.left + rect.width <= image.width && rect.top + rect.height <= image.height;
}

export function imageCropAfterDrag(crop: ImageCropRect, image: ImageBounds, handle: ImageCropHandle,
  dx: number, dy: number, preserveRatio = false): ImageCropRect {
  const { left, top, width, height } = crop;
  if (handle === 'move') {
    return { ...crop, left: clamp(left + Math.round(dx), 0, image.width - width),
      top: clamp(top + Math.round(dy), 0, image.height - height) };
  }

  const x = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
  const y = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
  const anchorX = x === 0 ? left + width / 2 : x > 0 ? left : left + width;
  const anchorY = y === 0 ? top + height / 2 : y > 0 ? top : top + height;
  const availableWidth = x === 0 ? 2 * Math.min(anchorX, image.width - anchorX) : x > 0 ? image.width - anchorX : anchorX;
  const availableHeight = y === 0 ? 2 * Math.min(anchorY, image.height - anchorY) : y > 0 ? image.height - anchorY : anchorY;
  let nextWidth = width + x * dx;
  let nextHeight = height + y * dy;
  if (preserveRatio) {
    // Project the pointer onto the active diagonal. A side handle resizes about the opposite side's midpoint.
    const delta = x && y ? (x * dx * width + y * dy * height) / (width ** 2 + height ** 2)
      : x ? x * dx / width : y * dy / height;
    const scale = clamp(1 + delta, Math.max(1 / width, 1 / height),
      Math.min(availableWidth / width, availableHeight / height));
    nextWidth = width * scale;
    nextHeight = height * scale;
  }

  nextWidth = clamp(Math.round(nextWidth), 1, availableWidth);
  nextHeight = clamp(Math.round(nextHeight), 1, availableHeight);
  return {
    left: x === 0 ? Math.round(anchorX - nextWidth / 2) : x > 0 ? anchorX : anchorX - nextWidth,
    top: y === 0 ? Math.round(anchorY - nextHeight / 2) : y > 0 ? anchorY : anchorY - nextHeight,
    width: nextWidth, height: nextHeight,
  };
}
