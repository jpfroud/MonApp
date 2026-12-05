import type { BoardObject } from './model';
import { chartSearchText } from './board-chart-view';
import { boardDocumentPreview } from './board-document-preview';
import { objectBodyFill } from './canvas-object-style';

export const searchableObjectTypes = ['sticky', 'text', 'rect', 'ellipse', 'card', 'frame', 'connector', 'arrow', 'line', 'code', 'document', 'chart', 'video'] as const;
export type SearchableObjectType = typeof searchableObjectTypes[number];
export type TextSearchType = SearchableObjectType | 'all';

export function stickySearchColor(object: BoardObject) {
  if (object.type !== 'sticky') return;
  const fill = objectBodyFill(object).trim().toLowerCase();
  if (!/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/u.test(fill)) return fill;
  const hex = fill.slice(1);
  const expanded = hex.length <= 4 ? Array.from(hex, digit => digit + digit).join('') : hex;
  return `#${expanded.length === 8 && expanded.endsWith('ff') ? expanded.slice(0, 6) : expanded}`;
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
  return searchableObjectTypes.some(value => value === object.type) && object.text !== undefined && pattern.test(object.text);
}

export function replaceObjectText(text: string, pattern: RegExp, replacement: string, replaceAll: boolean) {
  const target = replaceAll ? new RegExp(pattern.source, `${pattern.flags}g`) : pattern;
  return text.replace(target, () => replacement);
}
