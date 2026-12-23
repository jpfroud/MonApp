import { frameTitleText } from '../server/frame-appearance.mjs';
import { graphemes } from './plain-text-lines.ts';

/** Aucune lettre n’est plus étroite, en part de la taille du texte. */
const narrowest = 0.15;

/** Un titre de zone tient sur une ligne : trop long, il se coupe et le montre. */
export function frameTitleLine(text: string | undefined, width: number, size: number, measure: (value: string) => number): string {
  const title = frameTitleText(text).replaceAll('\t', '    ').trimEnd();
  const enough = Math.max(1, Math.ceil(width / (size * narrowest)));
  if (title.length <= enough && measure(title) <= width) return title;
  const letters = Array.from(graphemes.segment(title.slice(0, enough)), ({ segment }) => segment);
  const cut = (count: number) => `${letters.slice(0, count).join('').trimEnd()}…`;
  let kept = 0;
  for (let end = letters.length; kept < end;) {
    const middle = Math.ceil((kept + end) / 2);
    if (measure(cut(middle)) <= width) kept = middle;
    else end = middle - 1;
  }
  return kept ? cut(kept) : '';
}
