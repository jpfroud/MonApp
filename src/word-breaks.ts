/** Où une ligne peut se couper dans une suite de lettres sans espace, et quels mots méritent de rétrécir plutôt que d’être coupés. */

const unspaced = /[\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]/u;
const words = new Intl.Segmenter('und', { granularity: 'word' });
const softHyphen = '\u00ad';
const hyphenated = /(?<=\p{L}{2}-)(?=\p{L}{2})/u;

// Unicode compte aussi « · » parmi les signes du chinois : « étudiant·e » n’en est pas.
const ideographic = /(?![\u0000-\u2e7f])[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Bopomofo}\p{scx=Yi}\uff01-\uff9f]/u;
/** Signes qui n’ouvrent jamais une ligne en chinois ou en japonais : ponctuation fermante, allongement, petits kana. */
const neverFirst = /^[\p{Pe}\p{Pf}、。，．,.:;!?！？：；…‥・･·ー～〜％%‰℃°々〻ゝゞヽヾぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ。、ｧ-ｰﾞﾟ]/u;
/** Signes qui n’en finissent jamais une : ponctuation ouvrante, monnaie. */
const neverLast = /[\p{Ps}\p{Pi}¥$£€￥＄]$/u;
const signs = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** Chinois et japonais, sans espaces : la ligne se coupe entre deux signes, sauf avant « 。 » ou après « 「 ». Un mot latin ou un nombre y reste entier. */
function ideographicPieces(text: string): string[] {
  const pieces: string[] = [];
  let last = '';
  for (const { segment } of signs.segment(text)) {
    const joined = !last || !ideographic.test(last) && !ideographic.test(segment) || neverFirst.test(segment) || neverLast.test(last)
      || segment === '—' && last === '—';
    if (joined && pieces.length) pieces[pieces.length - 1] += segment;
    else pieces.push(segment);
    last = segment;
  }
  return pieces;
}

/** Morceaux d’un mot entre lesquels la ligne se coupe : signes du chinois et du japonais, mots du thaï, du lao, du khmer et du birman, trait d’union, césure proposée par un tiret conditionnel. */
export function wordPieces(text: string): string[] {
  // Une adresse écrite contre du chinois s’arrête où il commence : ses propres signes restent ensemble.
  if (ideographic.test(text)) return ideographicPieces(text).flatMap(piece => ideographic.test(piece) ? [piece] : wordPieces(piece));
  // Une adresse garde ses traits d’union : elle ne se coupe que si elle ne tient pas.
  if (/[\/@]/u.test(text) || !hyphenated.test(text) && !text.includes(softHyphen) && !unspaced.test(text)) return [text];
  return text.split(hyphenated).flatMap(part => part.split(/(?<=\u00ad)/u)).flatMap(part => unspaced.test(part) ? Array.from(words.segment(part), ({ segment }) => segment) : [part]);
}

/** Morceaux d’un mot d’une langue sans espaces ; tout autre mot reste entier, trait d’union compris. */
export const unspacedPieces = (text: string) => ideographic.test(text) || unspaced.test(text) ? wordPieces(text) : [text];

/** Mots et espaces d’une ligne, prêts à être coupés. */
export const lineTokens = (line: string): string[] => (line.match(/[ \t]+|[^ \t]+/gu) ?? []).flatMap(wordPieces);

/** Texte d’une ligne tel qu’il se peint : le tiret conditionnel qui la termine se voit. */
export const paintedText = (text: string) => text.replaceAll('\t', '    ').replace(/\u00ad$/u, '-');

/** « anticonstitutionnellement » : au-delà, une suite de lettres est une adresse, un code ou un nom composé, et se coupe. */
const longestCommonWord = 25;
const commonWord = /^[\p{L}\p{M}'’\-\u00ad]+$/u;

/** Mot courant : le texte rétrécit pour le garder entier. La ponctuation qui l’entoure ne compte pas. */
export function isCommonWord(token: string) {
  const word = token.replace(/^[^\p{L}]+|[^\p{L}\p{M}]+$/gu, '');
  return word.length <= longestCommonWord && commonWord.test(word);
}

/** `false` : aucun mot ne se coupe ; `long` : les mots courants restent entiers. */
export type WordBreaks = boolean | 'long';
export const mayBreak = (token: string, breaks: WordBreaks) => breaks === 'long' ? !isCommonWord(token) : breaks;

const characterWrappingScripts = /^[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{scx=Yi}]+$/u;
/** Écritures qui passent à la ligne entre deux signes : rien n’y est « coupé ». */
export const wrapsBetweenCharacters = (text: string) => characterWrappingScripts.test(text);
