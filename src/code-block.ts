export interface CodeBlockBox { x: number; y: number; w: number; h: number }
export interface CodeBlockLine { number: number; text: string; baseline: number }
export interface CodeBlockLayout {
  header: CodeBlockBox;
  body: CodeBlockBox;
  textClip: CodeBlockBox;
  label: { x: number; baseline: number };
  lineNumberX: number;
  lines: CodeBlockLine[];
}

export const codeBlockMetrics = Object.freeze({
  fontFamily: 'ui-monospace, SFMono-Regular, Consolas, Liberation Mono, monospace',
  fontSize: 13,
  headerFontSize: 11,
  lineHeight: 18,
  headerHeight: 29,
  radius: 9,
  tabSize: 4,
  sourceLimit: 8_192,
  visibleLineLimit: 256,
});

export const codeBlockColors = Object.freeze({
  surface: '#172335',
  header: '#22334a',
  border: '#33465f',
  text: '#e5eefc',
  muted: '#9eb2ce',
  label: '#d2e3fa', // hors traduction : couleur
});

const gutterWidth = 42;
const gutterGap = 9;
const paddingX = 12;
const paddingY = 8;
const headerBaseline = 19;
const unsafeDisplay = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff\ufffe\uffff]/gu;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function displayLine(line: string): string {
  const printable = line.replace(unsafeDisplay, '\uFFFD');
  if (!printable.includes('\t')) return printable;

  let column = 0;
  const segments = printable.split('\t');
  return segments.map((segment, index) => {
    let spaces = '';
    if (index) {
      const count = codeBlockMetrics.tabSize - column % codeBlockMetrics.tabSize;
      spaces = ' '.repeat(count);
      column += count;
    }
    if (/^[\x20-\x7e]*$/u.test(segment)) column += segment.length;
    else for (const _ of graphemes.segment(segment)) column += 1;
    return spaces + segment;
  }).join('');
}

function isLineBreak(code: number) {
  return code === 10 || code === 13 || code === 0x2028 || code === 0x2029;
}

function projectLines(source: string, clip: CodeBlockBox): CodeBlockLine[] {
  if (clip.w <= 0) return [];
  const { sourceLimit, visibleLineLimit, lineHeight, fontSize } = codeBlockMetrics;
  const limit = Math.min(source.length, sourceLimit);
  const firstOmitted = source.charCodeAt(limit);
  const lastIncluded = source.charCodeAt(limit - 1);
  const splitSurrogate = lastIncluded >= 0xd800 && lastIncluded <= 0xdbff && firstOmitted >= 0xdc00 && firstOmitted <= 0xdfff;
  const end = splitSurrogate ? limit - 1 : limit;
  const maxLines = Math.min(visibleLineLimit, Math.floor(clip.h / lineHeight));
  const lines: CodeBlockLine[] = [];
  let start = 0;
  for (let index = 0; index < maxLines; index += 1) {
    let stop = start;
    while (stop < end && !isLineBreak(source.charCodeAt(stop))) stop += 1;
    lines.push({ number: index + 1, text: displayLine(source.slice(start, stop)), baseline: clip.y + fontSize + index * lineHeight });
    if (stop === end) break;
    start = stop + (source.charCodeAt(stop) === 13 && source.charCodeAt(stop + 1) === 10 && stop + 1 < end ? 2 : 1);
  }
  return lines;
}

export function layoutCodeBlock(source: string | undefined, box: CodeBlockBox): CodeBlockLayout | null {
  const { x, y, w, h } = box;
  if (![x, y, w, h, x + w, y + h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  const header = { x, y, w, h: Math.min(h, codeBlockMetrics.headerHeight) };
  const body = { x, y: y + header.h, w, h: h - header.h };
  const textClip = {
    x: x + Math.min(w, gutterWidth),
    y: body.y + Math.min(body.h, paddingY),
    w: Math.max(0, w - gutterWidth - paddingX),
    h: Math.max(0, body.h - 2 * paddingY),
  };
  return {
    header, body, textClip,
    label: { x: x + Math.min(w, paddingX), baseline: y + Math.min(header.h, headerBaseline) },
    lineNumberX: x + Math.min(w, gutterWidth - gutterGap),
    lines: projectLines(source ?? '', textClip),
  };
}
