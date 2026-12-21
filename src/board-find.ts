import type { BoardObject } from './model';
import { chartSearchText } from './board-chart-view';
import { boardDocumentPreview } from './board-document-preview';
import { canonicalFillColor, objectBodyFill } from './canvas-object-style';
import { stickyBorderEnabled, stickyBorderInk } from './sticky-appearance';
import { frameAppearance } from '../server/frame-appearance.mjs';
import { parseTableText } from './table';

export const searchableObjectTypes = ['sticky', 'text', 'rect', 'ellipse', 'card', 'frame', 'connector', 'arrow', 'line', 'pen', 'image', 'table', 'code', 'document', 'chart', 'video'] as const;
export type SearchableObjectType = typeof searchableObjectTypes[number];
export type TextSearchType = SearchableObjectType | 'all';

export function supportsFillSearch(type: BoardObject['type'] | 'all') {
  return type === 'all' || type === 'sticky' || type === 'rect' || type === 'ellipse' || type === 'frame';
}

export function objectSearchFill(object: BoardObject) {
  if (!supportsFillSearch(object.type)) return;
  return canonicalFillColor(objectBodyFill(object));
}

export type SearchColorMode = 'fill' | 'stroke';

function supportsStrokeSearch(type: BoardObject['type'] | 'all') {
  return type === 'all' || type === 'sticky' || type === 'rect' || type === 'ellipse' || type === 'frame'
    || type === 'pen' || type === 'line' || type === 'arrow' || type === 'connector';
}

export function searchColorModes(type: BoardObject['type'] | 'all'): SearchColorMode[] {
  const modes: SearchColorMode[] = [];
  if (supportsFillSearch(type)) modes.push('fill');
  if (supportsStrokeSearch(type)) modes.push('stroke');
  return modes;
}

export function objectSearchColor(object: BoardObject, mode: SearchColorMode) {
  if (mode === 'fill') return objectSearchFill(object);
  if (!supportsStrokeSearch(object.type) || object.opacity === 0 || object.strokeWidth === 0) return;
  if (object.type === 'sticky' && !stickyBorderEnabled(object)) return;
  if (object.type === 'pen' && !object.points?.length) return;
  const color = canonicalFillColor(object.type === 'frame' ? frameAppearance(object).stroke
    : object.type === 'sticky' ? stickyBorderInk(object) : object.stroke ?? object.color ?? '#8065e9');
  if (color === 'transparent' || /^#[0-9a-f]{6}00$/u.test(color)) return;
  return color;
}

export function textSearchPattern(query: string, matchCase: boolean, wholeWord: boolean) {
  if (!query.trim()) return null;
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const word = '[\\p{L}\\p{N}\\p{M}\\p{Pc}]';
  return new RegExp(wholeWord ? `(?<!${word})${literal}(?!${word})` : literal, matchCase ? 'u' : 'iu');
}

export function matchesObjectText(object: BoardObject, pattern: RegExp, type: TextSearchType) {
  if (type !== 'all' && object.type !== type) return false;
  if (object.type === 'document') return pattern.test(boardDocumentPreview(object).text);
  if (object.type === 'chart') return pattern.test(chartSearchText(object));
  if (object.type === 'table') return parseTableText(object.text).some(row => row.some(cell => pattern.test(cell)));
  if (object.type === 'image') return pattern.test(object.imageAlt ?? '') || pattern.test(object.text ?? '');
  if (object.type === 'pen') return false;
  return searchableObjectTypes.some(value => value === object.type) && object.text !== undefined && pattern.test(object.text);
}

export function replaceObjectText(text: string, pattern: RegExp, replacement: string, replaceAll: boolean) {
  const target = replaceAll ? new RegExp(pattern.source, `${pattern.flags}g`) : pattern;
  return text.replace(target, () => replacement);
}
