import { locale } from './i18n/text.ts';

/** Initiales des deux premiers mots écrits en lettres ou en chiffres ; à défaut, le premier signe, entier même quand c’est un émoji. */
export function personInitials(name: string) {
  const letters = name.trim().split(/\s+/u).flatMap(word => /[\p{L}\p{N}]/u.exec(word)?.[0] ?? []);
  if (letters.length) return letters.slice(0, 2).join('').toLocaleUpperCase(locale);
  return [...new Intl.Segmenter(locale).segment(name.trim())][0]?.segment ?? '?';
}
