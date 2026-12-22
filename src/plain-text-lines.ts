import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';

export const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** Une ligne est peinte dès que sa ligne de base tient dans la zone. */
export function visibleLines(height: number, leading: number) {
  return Math.max(1, Math.ceil(height / leading - 0.77));
}

/** Lignes d’un libellé simple, coupées comme celles du texte enrichi : rien ne bouge à la fin de la saisie. */
export function plainCanvasLines(text: string, box: { width: number; height: number }, leading: number, measure: (value: string) => number) {
  const lines: string[] = [];
  const limit = visibleLines(box.height, leading);
  const fits = (value: string) => measure(value.replaceAll('\t', '    ')) <= box.width;
  for (const paragraph of normalizeBoardRichTextLines(text).split('\n')) {
    let line = '';
    for (const token of paragraph.match(/[ \t]+|[^ \t]+/gu) ?? []) {
      if (fits(line + token)) { line += token; continue; }
      if (line.trimEnd()) {
        lines.push(line.trimEnd());
        if (lines.length === limit) return lines;
      }
      line = '';
      if (/^[ \t]/u.test(token)) continue;
      if (fits(token)) { line = token; continue; }
      for (const { segment } of graphemes.segment(token)) {
        if (line && !fits(line + segment)) {
          lines.push(line);
          if (lines.length === limit) return lines;
          line = '';
        }
        line += segment;
      }
    }
    lines.push(line.trimEnd());
    if (lines.length === limit) return lines;
  }
  return lines;
}
