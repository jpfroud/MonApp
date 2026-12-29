const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** Début d’un texte, de `limit` unités au plus, sans couper un émoji ni une lettre accentuée. */
export function wholeStart(text: string, limit: number) {
  if (text.length <= limit) return text;
  let end = 0;
  for (const { index, segment } of graphemes.segment(text)) {
    if (index + segment.length > limit) break;
    end = index + segment.length;
  }
  return text.slice(0, end);
}
