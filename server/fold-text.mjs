/**
 * Lettres que deux personnes tapent autrement pour le même mot, et que la décomposition d’Unicode laisse telles quelles : « đ », « ł », « ø »,
 * « ß », le « ı » turc, et les lettres que les claviers arabe et persan ne partagent pas.
 */
const sameLetters = { œ: 'oe', æ: 'ae', đ: 'd', ð: 'd', ł: 'l', ø: 'o', ß: 'ss', ς: 'σ', ı: 'i', ħ: 'h', þ: 'th',
  ك: 'ک', ي: 'ی', ى: 'ی', ة: 'ه', ٱ: 'ا',
  // hors traduction : apostrophes à confondre
  '\u2018': '\'', '\u2019': '\'', '\u02bc': '\'', '\u02b9': '\'', '\uff07': '\'' };
const otherLetters = new RegExp(`[${Object.keys(sameLetters).join('')}]`, 'gu');
/**
 * Accents du latin, du grec et du cyrillique, voyelles facultatives de l’arabe et de l’hébreu, signes sans largeur. Les voyelles du hindi, du
 * thaï ou du tamoul sont aussi des « marques » pour Unicode, mais elles font le mot : les ôter confondrait « दिल » et « दल ».
 */
const optional = /[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u0610-\u061a\u061c\u0640\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7\u06e8\u06ea-\u06ed\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe00-\ufe0f\ufe20-\ufe2f\u00ad\u200b-\u200f\u2060\ufeff]/gu;

/**
 * Forme comparable d’un texte cherché, la même partout : sans accents ni casse, « œ » et « æ » en deux lettres, une seule apostrophe,
 * lettres pleine chasse des claviers japonais et chinois ramenées aux ordinaires, et tout blanc (espace insécable, retour à la ligne) à une espace.
 */
export function foldText(value) {
  return value.replace(/[\uff00-\uffef]+/gu, wide => wide.normalize('NFKC')).normalize('NFD').replace(optional, '')
    .toLocaleLowerCase('fr').replace(otherLetters, letter => sameLetters[letter]).replace(/\s+/gu, ' ');
}
