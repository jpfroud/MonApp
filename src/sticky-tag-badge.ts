import type { BoardObject } from './model';

export const stickyTagBadgeStyle = { height: 18, size: 11, fill: '#e7f2ef', ink: '#245649' };

export function stickyTagBadge(object: BoardObject) {
  if (object.type !== 'sticky' || !object.tags?.length || object.w < 72 || object.h < 64) return null;
  const { height, size } = stickyTagBadgeStyle;
  const count = object.tags.length > 1 ? `+${object.tags.length - 1}` : '';
  const width = object.w - 24;
  const chars = [...object.tags[0]];
  const labelWidth = width - 14 - (count ? 20 : 0);
  const limit = Math.max(2, Math.floor(labelWidth / (size * 0.62)));
  const label = chars.length > limit ? `${chars.slice(0, limit - 1).join('')}…` : object.tags[0];
  return { x: object.x + 12, y: object.y + object.h - height - 8, w: width, h: height, label, labelWidth, count };
}
