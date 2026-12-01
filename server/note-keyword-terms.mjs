const maximumKeywordLength = 64;
const termPattern = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu;
const commonTerms = new Set([
  'a', 'à', 'au', 'aux', 'avec', 'c', 'ce', 'ces', 'cet', 'cette', 'd', 'dans', 'de', 'des', 'du',
  'elle', 'elles', 'en', 'est', 'et', 'il', 'ils', 'j', 'je', 'l', 'la', 'le', 'les', 'leur', 'leurs',
  'lui', 'm', 'mais', 'me', 'mes', 'mon', 'n', 'ne', 'nos', 'notre', 'nous', 'on', 'ou', 'où', 'par',
  'pas', 'pour', 'qu', 'que', 'qui', 's', 'sa', 'se', 'ses', 'son', 'sur', 't', 'ta', 'te', 'tes', 'ton',
  'tu', 'un', 'une', 'vos', 'votre', 'vous', 'y',
  'am', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'but', 'by', 'for', 'from', 'had', 'has', 'have', 'he',
  'her', 'him', 'his', 'i', 'in', 'into', 'is', 'it', 'its', 'my', 'not', 'of', 'or', 'our',
  'she', 'so', 'that', 'the', 'their', 'them', 'they', 'this', 'to', 'us', 'was', 'we', 'were', 'what',
  'when', 'which', 'who', 'with', 'you', 'your',
]);

export function* noteKeywordTerms(text) {
  const normalized = text.normalize('NFC').toLowerCase().normalize('NFC');
  for (const [term] of normalized.matchAll(termPattern)) {
    if (term.length <= maximumKeywordLength && !commonTerms.has(term)) yield term;
  }
}

export function sharedNoteKeywords(notes) {
  const postings = new Map();
  for (const [index, { text }] of notes.entries()) {
    if (!text) continue;
    for (const term of noteKeywordTerms(text)) {
      const seen = postings.get(term);
      // Avoid allocating a list for a term that has only occurred in one note.
      if (seen === undefined) postings.set(term, index);
      else if (typeof seen === 'number') {
        if (seen !== index) postings.set(term, [seen, index]);
      } else if (seen.at(-1) !== index) seen.push(index);
    }
  }
  const shared = [];
  for (const [term, hits] of postings) if (Array.isArray(hits)) shared.push([term, hits]);
  return shared.sort(([leftKey, left], [rightKey, right]) => right.length - left.length || (leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0));
}
