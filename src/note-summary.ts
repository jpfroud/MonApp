import { noteKeywordTerms, sharedNoteKeywords } from '../server/note-keyword-terms.mjs';
import { t } from './i18n/text.ts';

export const maximumSummaryNotes = 40;
const maximumExcerpts = 8;
const maximumCandidatesPerNote = 16;
const maximumExcerptCharacters = 220;
const extractBoundary = /[\r\n]+|(?<=[.!?…])\s+/gu;

type Source = { id: string; text?: string };
type Candidate = { text: string; sourceIds: string[]; score: number };

function boundedExcerpt(text: string) {
  const characters = Array.from(text);
  return characters.length <= maximumExcerptCharacters
    ? text : characters.slice(0, maximumExcerptCharacters - 1).join('').trimEnd() + '…';
}

export function summarizeNotes(notes: readonly Source[]) {
  if (notes.length > maximumSummaryNotes) throw new RangeError(t('La sélection dépasse le nombre maximal de post-it.'));
  const keywords = sharedNoteKeywords(notes).slice(0, 5);
  const weights = new Map(keywords.map(([keyword, sources]) => [keyword, sources.length]));
  const candidates = new Map<string, Candidate>();
  for (const { id, text } of notes) {
    const seen = new Set<string>();
    for (const part of (text ?? '').split(extractBoundary)) {
      const excerpt = part.trim();
      if (!excerpt || seen.has(excerpt)) continue;
      seen.add(excerpt);
      const known = candidates.get(excerpt);
      if (known) known.sourceIds.push(id);
      else {
        const score = [...new Set(noteKeywordTerms(excerpt))].reduce((sum, keyword) => sum + (weights.get(keyword) ?? 0), 0);
        candidates.set(excerpt, { text: excerpt, sourceIds: [id], score });
      }
      if (seen.size === maximumCandidatesPerNote) break;
    }
  }

  const ranked = [...candidates.values()].sort((first, second) =>
    second.sourceIds.length - first.sourceIds.length || second.score - first.score);
  const selected = new Set<Candidate>();
  const cited = new Set<string>();
  for (const candidate of ranked) {
    if (candidate.sourceIds.every(id => cited.has(id))) continue;
    selected.add(candidate);
    candidate.sourceIds.forEach(id => cited.add(id));
    if (selected.size === maximumExcerpts) break;
  }
  for (const candidate of ranked) {
    if (selected.size === maximumExcerpts) break;
    selected.add(candidate);
  }
  return {
    keywords: keywords.map(([keyword]) => keyword),
    excerpts: [...selected].map(({ text, sourceIds }) => ({ text: boundedExcerpt(text), sourceIds })),
  };
}
