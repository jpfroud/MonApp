import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';
import { keepTextSigns } from './french-signs.ts';
import { lineTokens, paintedText } from './word-breaks.ts';

export const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** Une ligne est peinte dès que sa ligne de base tient dans la zone. */
export function visibleLines(height: number, leading: number) {
  return Math.max(1, Math.ceil(height / leading - 0.77));
}

/** Des mots manquent à ces lignes : la zone est trop petite pour les montrer tous. */
export function hidesText(text: string, lines: readonly string[]) {
  const written = (value: string) => value.replace(/\s/gu, '').length;
  return lines.reduce((count, line) => count + written(line), 0) < written(text);
}

/** Le plus grand début, de 0 à `count` éléments, qui tient. La largeur ne se mesure que quelques fois par ligne. */
export function longestFit(count: number, fits: (size: number) => boolean) {
  let kept = 0, step = 1;
  while (kept < count && fits(Math.min(count, kept + step))) {
    kept = Math.min(count, kept + step);
    step *= 2;
  }
  if (kept === count) return count;
  let beyond = Math.min(count, kept + step);
  while (beyond - kept > 1) {
    const middle = (kept + beyond) >> 1;
    if (fits(middle)) kept = middle;
    else beyond = middle;
  }
  return kept;
}

/** Lignes d’un texte à taille « Auto » : la dernière se voit jusqu’au bas de ses lettres. */
export const wholeLines = (height: number, leading: number) => Math.max(1, Math.floor(height / leading + 1e-6));

/** Lignes d’un libellé simple, coupées comme celles du texte enrichi : rien ne bouge à la fin de la saisie. */
export function plainCanvasLines(text: string, box: { width: number; height: number }, leading: number, measure: (value: string) => number) {
  return wrapPlain(text, box, leading, measure).map(line => line.replace(/\u00ad$/u, '-'));
}

function wrapPlain(text: string, box: { width: number; height: number }, leading: number, measure: (value: string) => number) {
  const lines: string[] = [];
  const limit = visibleLines(box.height, leading);
  const fits = (value: string) => measure(paintedText(value)) <= box.width;
  for (const paragraph of normalizeBoardRichTextLines(text).split('\n')) {
    let line = '';
    const tokens = keepTextSigns(lineTokens(paragraph), fits);
    for (let index = 0; index < tokens.length; index++) {
      const start = line, from = index;
      const reach = (size: number) => start + tokens.slice(from, from + size).join('');
      const taken = longestFit(tokens.length - from, size => fits(reach(size)));
      line = reach(taken);
      index += taken;
      if (index === tokens.length) break;
      const token = tokens[index];
      if (line.trimEnd()) {
        lines.push(line.trimEnd());
        if (lines.length === limit) return lines;
      }
      line = '';
      if (/^[ \t]/u.test(token)) continue;
      if (fits(token)) { line = token; continue; }
      const signs = Array.from(graphemes.segment(token), ({ segment }) => segment);
      for (let first = 0; first < signs.length;) {
        if (line) {
          lines.push(line);
          if (lines.length === limit) return lines;
        }
        const size = Math.max(1, longestFit(signs.length - first, count => fits(signs.slice(first, first + count).join(''))));
        line = signs.slice(first, first + size).join('');
        first += size;
      }
    }
    lines.push(line.trimEnd());
    if (lines.length === limit) return lines;
  }
  return lines;
}
