/**
 * Texte écrit dans une cellule de n’importe quel CSV de Canevif. Un tableur lit =, +, - ou @ en tête comme une formule : une apostrophe
 * en fait un texte. Un tableur réglé sur un autre séparateur recoupe aussi la cellule à chaque « , », « ; », tabulation ou saut de ligne :
 * le morceau qui suit est protégé de la même façon.
 */
const start = /^(?='*(?:[\t\r\n]|(?:(?![\t\r\n])[\s\u0000-\u001F\u007F\u200B\uFEFF])*[=+\-@＝＋－＠]))/u;
const piece = /(?<=[,;\t\r\n])(?='*(?:(?![\t\r\n])[\s"\u0000-\u001F\u007F\u200B\uFEFF])*[=+\-@＝＋－＠])(?!- (?!\p{L}{1,3}\d)\p{L}[\p{L}\p{N} .’?%-]*(?:[,;\t\r\n]|$))/gu;
/** Les mêmes endroits, une fois l’apostrophe posée. */
const protectedStart = /^'(?='*(?:[\t\r\n]|(?:(?![\t\r\n])[\s\u0000-\u001F\u007F\u200B\uFEFF])*[=+\-@＝＋－＠]))/u;
const protectedPiece = /(?<=[,;\t\r\n])'(?='*(?:(?![\t\r\n])[\s"\u0000-\u001F\u007F\u200B\uFEFF])*[=+\-@＝＋－＠])/gu;

/** Une apostrophe déjà écrite devant une formule en reçoit une aussi : relue, elle ne se confond pas avec celle de la protection. */
export const csvLiteral = value => value.replace(piece, "'").replace(start, "'");

/** Texte d’origine d’une cellule protégée. À n’employer que si le fichier relu est exactement celui de Canevif. */
export const csvOriginal = value => value.replace(protectedStart, '').replace(protectedPiece, '');

export const csvCell = value => `"${csvLiteral(value).replaceAll('"', '""')}"`;
