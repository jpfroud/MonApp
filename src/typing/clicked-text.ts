export type Passage = { start: number; end: number };

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

/** Un clic place le curseur, deux prennent le mot, trois tout le texte. */
export function clickedText(text: string, offset: number, clicks: number): Passage {
  if (clicks > 2) return { start: 0, end: text.length };
  const word = clicks === 2 && text ? words.segment(text).containing(Math.min(offset, text.length - 1)) : undefined;
  return word ? { start: word.index, end: word.index + word.segment.length } : { start: offset, end: offset };
}
