import type { BoardObject } from './model';
import { chartSearchText } from './board-chart-view';
import { boardDocumentPreview } from './board-document-preview';
import { automaticPassageInk, canonicalFillColor, hasAutomaticInk, inkOnFill, isAutomaticInk, objectBodyFill, labelInkAppearance } from './canvas-object-style';
import type { BoardPaper } from './board-background';
import { connectionLabelStyle, isConnectionLine } from './connection-line';
import { normalizeBoardRichTextLines } from './board-rich-text-layout';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { stickyBorderEnabled, stickyBorderInk } from './sticky-appearance';
import { frameAppearance } from '../server/frame-appearance.mjs';
import { parseTableText } from './table';

const hasFill = ({ type }: BoardObject) => type === 'sticky' || type === 'rect' || type === 'ellipse' || type === 'frame';

export type SearchColorMode = 'fill' | 'stroke' | 'ink';

function transparentInk(color: string) {
  if (color === 'transparent' || /^#[0-9a-f]{6}00$/u.test(color)) return true;
  // CSS accepts both comma-separated legacy alpha and the slash form of modern colors.
  const alpha = /(?:\/|^(?:rgba?|hsla?)\([^,]+,[^,]+,[^,]+,)\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?)\s*\)$/iu.exec(color);
  return alpha !== null && Number.parseFloat(alpha[1]) <= 0;
}

export function objectSearchColor(object: BoardObject, mode: 'fill' | 'stroke') {
  if (mode === 'fill') return hasFill(object) ? canonicalFillColor(objectBodyFill(object)) : undefined;
  if (!hasFill(object) && object.type !== 'pen' && !isConnectionLine(object) || object.opacity === 0 || object.strokeWidth === 0) return;
  if (object.type === 'sticky' && !stickyBorderEnabled(object)) return;
  if (object.type === 'pen' && !object.points?.length) return;
  const color = canonicalFillColor(object.type === 'frame' ? frameAppearance(object).stroke
    : object.type === 'sticky' ? stickyBorderInk(object) : object.stroke ?? object.color ?? '#8065e9');
  if (transparentInk(color)) return;
  return color;
}

export function objectSearchInk(object: BoardObject, paper: BoardPaper,
  format?: BoardLabelTextFormat, textBackground?: string): string[] {
  if (!hasFill(object) && object.type !== 'text' && !isConnectionLine(object)
    || object.opacity === 0 || object.type === 'frame' && object.frameTitleHidden) return [];
  const text = normalizeBoardRichTextLines(object.text ?? '');
  const label = format?.label.basis === text ? format.label : undefined;
  const base = isConnectionLine(object) ? connectionLabelStyle(object).color
    : labelInkAppearance(object, paper, object.type === 'text' ? textBackground : undefined).foreground;
  const colors = new Set<string>();
  function include(value: string) {
    const color = canonicalFillColor(value);
    if (!transparentInk(color)) colors.add(color);
  }
  let end = 0;
  for (const run of label?.runs ?? []) {
    if (text.slice(end, run.start).trim()) include(base);
    if (text.slice(run.start, run.end).trim()) include(run.highlight && (run.color ? isAutomaticInk(run.color) : !isConnectionLine(object) && hasAutomaticInk(object)) ? inkOnFill(run.highlight)
      : !run.color ? base : isAutomaticInk(run.color) ? automaticPassageInk(object, base, paper) : run.color);
    end = run.end;
  }
  if (text.slice(end).trim() || label?.list?.some(line => !line.continuation)) include(base);
  return [...colors];
}

/** `sameLine` : pour remplacer, une espace ne vaut pas un retour à la ligne, sinon deux lignes se réuniraient sans prévenir. */
export function textSearchPattern(query: string, matchCase: boolean, wholeWord: boolean, sameLine = false) {
  if (!query.trim()) return null;
  const plain = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Un « é » s’écrit d’un signe ou de deux : les deux formes se valent, et « e » ne trouve pas la moitié de la seconde.
  // Une apostrophe droite trouve la typographique, et une espace trouve l’insécable ou le retour à la ligne.
  const literal = query.normalize('NFC').replace(/\s+|\P{M}\p{M}*/gu, sign => {
    if (/^\s+$/u.test(sign)) return sameLine ? '[^\\S\\r\\n]+' : '\\s+';
    if (/^['‘’ʼ]$/u.test(sign)) return '[\'‘’ʼ]';
    const whole = sign.normalize('NFD');
    return whole === sign ? plain(sign) : `(?:${plain(sign)}|${plain(whole)})`;
  }) + (/\p{L}\p{M}*$/u.test(query) ? '(?!\\p{M})' : '');
  const word = '[\\p{L}\\p{N}\\p{M}\\p{Pc}]';
  return new RegExp(wholeWord ? `(?<!${word})${literal}(?!${word})` : literal, matchCase ? 'u' : 'iu');
}

/** `written` : seulement le texte qu’un remplacement peut réécrire, sans la description d’une carte, ses étiquettes ni le libellé d’une branche. */
export function matchesObjectText(object: BoardObject, pattern: RegExp, written = false) {
  if (!written && [object.cardDescription, object.mindMapBranchLabel?.text, ...object.tags ?? []].some(text => text && pattern.test(text))) return true;
  if (object.type === 'document') return pattern.test(boardDocumentPreview(object).text);
  if (object.type === 'chart') return pattern.test(chartSearchText(object));
  if (object.type === 'table') return parseTableText(object.text).some(row => row.some(cell => pattern.test(cell)));
  if (object.type === 'image') return pattern.test(object.imageAlt ?? '') || pattern.test(object.text ?? '');
  if (object.type === 'pen') return false;
  return pattern.test(object.text ?? '');
}

/** Le texte de remplacement est pris à la lettre : « $& » n’y a aucun sens particulier. */
export function replaceObjectText(text: string, pattern: RegExp, replacement: string) {
  return text.replace(new RegExp(pattern.source, `${pattern.flags}g`), () => replacement);
}
