import type { BoardObject, Point } from './model';
import { textStyle } from './canvas-object-style.ts';
import { maximumTextSize, minimumTextSize } from '../server/text-size.mjs';
import { shapeRotationDegrees } from '../server/shape-rotation.mjs';

export type TextGrip = 'nw' | 'ne' | 'sw' | 'se' | 'w' | 'e';

// Moving a corner projects the pointer onto the diagonal. Moving a side projects it
// onto the local horizontal axis. Both keep the opposite grip fixed in world space.
export function resizeText(object: BoardObject, handle: TextGrip, grip: Point, end: Point) {
  const { x, y, w, h } = object;
  const corner = handle.length === 2;
  const { fontSize } = textStyle(object);
  if (corner && !fontSize) return { x, y, w, h };
  const radians = shapeRotationDegrees(object) * Math.PI / 180;
  const cos = Math.cos(radians), sin = Math.sin(radians);
  const horizontal = handle.includes('w') ? -w : w;
  const vertical = !corner ? 0 : handle.includes('n') ? -h : h;
  const dx = horizontal * cos - vertical * sin;
  const dy = horizontal * sin + vertical * cos;
  const requested = ((end.x - grip.x) * dx + (end.y - grip.y) * dy) / (dx * dx + dy * dy);

  // The change in origin is linear in (scale - 1). Bound that one value before
  // applying it to every field so a saturated coordinate cannot move the anchor.
  const shiftX = (dx - w) / 2;
  const shiftY = (dy - (corner ? h : 0)) / 2;
  let lower = Math.min(1, 16 / w) - 1, upper = 1e6 / w - 1;
  if (corner) {
    lower = Math.max(lower, Math.min(1, 16 / h) - 1, Math.min(1, minimumTextSize / fontSize) - 1);
    upper = Math.min(upper, 1e6 / h - 1, Math.max(1, maximumTextSize / fontSize) - 1);
  }
  for (const [origin, shift] of [[x, shiftX], [y, shiftY]]) {
    if (!shift) continue;
    const a = (-1e8 - origin) / shift, b = (1e8 - origin) / shift;
    lower = Math.max(lower, Math.min(a, b));
    upper = Math.min(upper, Math.max(a, b));
  }
  const delta = Math.min(upper, Math.max(lower, requested));
  if (Math.abs(delta) < 1e-12) return { x, y, w, h };
  const position = (value: number) => Math.min(1e8, Math.max(-1e8, value));
  const size = (value: number, min: number, max: number) =>
    Math.min(Math.max(max, value), Math.max(Math.min(min, value), value * (1 + delta)));
  return { x: position(x + delta * shiftX), y: position(y + delta * shiftY),
    w: size(w, 16, 1e6), h: corner ? size(h, 16, 1e6) : h,
    ...(corner && { fontSize: size(fontSize, minimumTextSize, maximumTextSize) }) };
}

/** Donne à un texte sa nouvelle hauteur ; son bord supérieur reste en place, même pivoté. */
export function growText(object: BoardObject, h: number): Partial<Pick<BoardObject, 'x' | 'y' | 'h'>> {
  const radians = shapeRotationDegrees(object) * Math.PI / 180;
  if (!radians) return { h };
  const shift = (h - object.h) / 2;
  return { x: object.x - Math.sin(radians) * shift, y: object.y + (Math.cos(radians) - 1) * shift, h };
}
