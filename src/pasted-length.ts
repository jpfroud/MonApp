import { locale, plural } from './i18n/text.ts';

/** Caractères d’un collage que la limite d’un champ laisse dehors : le navigateur les coupe sans rien dire. */
export function cutFromPaste({ value, selectionStart, selectionEnd }: Pick<HTMLTextAreaElement, 'value' | 'selectionStart' | 'selectionEnd'>, pasted: string, limit: number) {
  return Math.max(0, value.length - (selectionEnd - selectionStart) + pasted.replace(/\r\n?/gu, '\n').length - limit);
}

export const cutPasteNotice = (count: number, limit: number) =>
  plural(count, 'Collage coupé : {count} caractère n’a pas tenu. La limite est de {limit}.', 'Collage coupé : {count} caractères n’ont pas tenu. La limite est de {limit}.',
    { count: count.toLocaleString(locale), limit: limit.toLocaleString(locale) });
