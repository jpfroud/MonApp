import { normalizeEditableLabelFormat } from './board-rich-text.mjs';

/** Au-delà, le texte se montre sans sa mise en forme. */
export const typingFormatLimit = 4096;

const labelOf = (style, text) => normalizeEditableLabelFormat({ version: 1, label: { basis: text, ...style } }, text, { lists: true, highlights: true });
const styleOf = format => {
  if (!format) return null;
  const { basis: _, ...style } = format.label;
  return style;
};

/**
 * Mise en forme d’un texte en cours de frappe, sans répéter le texte. Une adresse n’y part jamais : un lien ne montre que son trait.
 * `undefined` si elle ne peut pas se montrer, `null` pour un texte sans mise en forme.
 */
export function typingStyle(format, text) {
  if (!format) return format;
  const { basis, defaults, runs, list } = format.label;
  if (basis !== text) return undefined;
  return readTypingStyle({ ...(defaults && { defaults }), ...(list && { list }),
    ...(runs && { runs: runs.map(({ link, ...run }) => link === undefined ? run : { ...run, underline: true }) }) }, text);
}

/** Relit celle qu’une autre page envoie. Mauvaise ou trop longue, elle s’ignore : le texte passe quand même. */
export function readTypingStyle(style, text) {
  if (style === undefined || style === null) return style;
  try { return JSON.stringify(style).length > typingFormatLimit ? undefined : styleOf(labelOf(style, text)); } catch { return undefined; }
}

/** Le format que le tableau sait peindre. */
export function typingLabelFormat(style, text) {
  try { return style ? labelOf(style, text) : null; } catch { return null; }
}
