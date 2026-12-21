import type { BoardObject } from './model';
import { chartSearchText } from './board-chart-view';
import { boardDocumentPreview } from './board-document-preview';
import { canonicalFillColor, objectBodyFill, labelInkAppearance } from './canvas-object-style';
import { boardBackgrounds, type BoardBackground } from './board-background';
import { connectionLabelStyle, isConnectionLine } from './connection-line';
import { normalizeBoardRichTextLines } from './board-rich-text-layout';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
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

export type SearchColorMode = 'fill' | 'stroke' | 'ink';

function supportsStrokeSearch(type: BoardObject['type'] | 'all') {
  return type === 'all' || type === 'sticky' || type === 'rect' || type === 'ellipse' || type === 'frame'
    || type === 'pen' || type === 'line' || type === 'arrow' || type === 'connector';
}

function supportsInkSearch(type: BoardObject['type'] | 'all') {
  return type === 'all' || type === 'sticky' || type === 'text' || type === 'rect' || type === 'ellipse'
    || type === 'frame' || type === 'line' || type === 'arrow' || type === 'connector';
}

export function searchColorModes(type: BoardObject['type'] | 'all'): SearchColorMode[] {
  const modes: SearchColorMode[] = [];
  if (supportsFillSearch(type)) modes.push('fill');
  if (supportsStrokeSearch(type)) modes.push('stroke');
  if (supportsInkSearch(type)) modes.push('ink');
  return modes;
}

function transparentInk(color: string) {
  if (color === 'transparent' || /^#[0-9a-f]{6}00$/u.test(color)) return true;
  // CSS accepts both comma-separated legacy alpha and the slash form of modern colors.
  const alpha = /(?:\/|^(?:rgba?|hsla?)\([^,]+,[^,]+,[^,]+,)\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?)\s*\)$/iu.exec(color);
  return alpha !== null && Number.parseFloat(alpha[1]) <= 0;
}

export function objectSearchColor(object: BoardObject, mode: 'fill' | 'stroke') {
  if (mode === 'fill') return objectSearchFill(object);
  if (!supportsStrokeSearch(object.type) || object.opacity === 0 || object.strokeWidth === 0) return;
  if (object.type === 'sticky' && !stickyBorderEnabled(object)) return;
  if (object.type === 'pen' && !object.points?.length) return;
  const color = canonicalFillColor(object.type === 'frame' ? frameAppearance(object).stroke
    : object.type === 'sticky' ? stickyBorderInk(object) : object.stroke ?? object.color ?? '#8065e9');
  if (transparentInk(color)) return;
  return color;
}

export function objectSearchInk(object: BoardObject, background: BoardBackground,
  format?: BoardLabelTextFormat, textBackground?: string): string[] {
  if (!supportsInkSearch(object.type) || object.opacity === 0 || object.type === 'frame' && object.frameTitleHidden) return [];
  const text = normalizeBoardRichTextLines(object.text ?? '');
  const label = format?.label.basis === text ? format.label : undefined;
  const base = isConnectionLine(object) ? connectionLabelStyle(object).color
    : labelInkAppearance(object, boardBackgrounds[background], object.type === 'text' ? textBackground : undefined).foreground;
  const colors = new Set<string>();
  function include(value: string) {
    const color = canonicalFillColor(value);
    if (!transparentInk(color)) colors.add(color);
  }
  let end = 0;
  for (const run of label?.runs ?? []) {
    if (text.slice(end, run.start).trim()) include(base);
    if (text.slice(run.start, run.end).trim()) include(run.color ?? base);
    end = run.end;
  }
  if (text.slice(end).trim() || label?.list?.some(line => !line.continuation)) include(base);
  return [...colors];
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
