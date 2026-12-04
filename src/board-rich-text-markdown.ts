import { boardRichTextLimits } from '../server/board-rich-text.mjs';
import type { BoardRichTextRun } from '../server/board-rich-text.mjs';

type InlineStyle = Pick<BoardRichTextRun, 'bold' | 'italic' | 'strikethrough' | 'family'>;

// Inline clipboard marks have a closed grammar. Unmatched text, URLs and HTML remain literal.
const inlineMarkup = /(?<![\\`])(?<code>`{1,3})(?<mono>[^`\r\n]+)\k<code>(?!`)|(?<![\\\p{L}\p{M}\p{N}*])(?<star>\*{1,3})(?<em>[^\s*](?:[^*\r\n]*?[^\s*])?)\k<star>(?![\p{L}\p{M}\p{N}*])|(?<![\\\p{L}\p{M}\p{N}_])(?<underscore>_{1,3})(?<under>[^\s_](?:[^_\r\n]*?[^\s_])?)\k<underscore>(?![\p{L}\p{M}\p{N}_])|(?<![\\~])~~(?<strike>[^\s~](?:[^~\r\n]*?[^\s~])?)~~(?!~)/gu;

function equalInlineStyle(left: InlineStyle, right: InlineStyle) {
  return left.bold === right.bold && left.italic === right.italic && left.strikethrough === right.strikethrough
    && left.family === right.family;
}

export function parseBoardRichTextMarkdownLine(line: string): { value: string; runs: BoardRichTextRun[] } {
  if (line.length > boardRichTextLimits.text || /[\r\n]/u.test(line)) return { value: line, runs: [] };

  let value = '';
  const runs: BoardRichTextRun[] = [];
  function append(text: string, style: InlineStyle) {
    if (!text) return;
    const start = value.length;
    value += text;
    if (!Object.keys(style).length) return;
    const last = runs.at(-1);
    if (last?.end === start && equalInlineStyle(last, style)) last.end = value.length;
    else runs.push({ start, end: value.length, ...style });
  }

  function parse(source: string, style: InlineStyle, depth: number) {
    let offset = 0;
    if (depth < 3) for (const match of source.matchAll(inlineMarkup)) {
      append(source.slice(offset, match.index), style);
      const { mono, em, under, strike, star, underscore } = match.groups ?? {};
      const emphasis = (star ?? underscore)?.length ?? 0;
      if (mono !== undefined) append(mono, { ...style, family: 'mono' });
      else if (strike !== undefined) parse(strike, { ...style, strikethrough: true }, depth + 1);
      else if (em !== undefined || under !== undefined) parse(em ?? under, { ...style,
        ...(emphasis > 1 && { bold: true }), ...(emphasis !== 2 && { italic: true }),
      }, depth + 1);
      offset = match.index + match[0].length;
    }
    append(source.slice(offset), style);
  }

  parse(line, {}, 0);
  return { value, runs };
}
