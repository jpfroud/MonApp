/** Les blancs d’affilée se réduisent d’abord : aucune des lectures qui suivent n’en parcourt une longue suite. */
export const squeezed = text => text.replace(/\r\n?/gu, '\n').replace(/[^\S\n]+/gu, ' ').replace(/ ?\n ?/gu, '\n').replace(/\n{3,}/gu, '\n\n');

const withoutMarkup = text => text.replace(/\*\*|__|`+/gu, '')
  .replace(/!?\[([^\]\n]{0,400})\]\([^)\n]{0,500}\)/gu, '$1')
  .replace(/<!--[\s\S]{0,500}?-->|<\/?[a-z][^<>]{0,2000}>/giu, '')
  .replace(/\b[a-z][a-z0-9+.-]{1,20}:\/\/+/giu, '').replace(/\b(?:javascript|data|vbscript|mailto|file):(?=\S)/giu, '');

/** Texte venu du modèle : une simple suite de caractères. Ni balise, ni adresse active, ni signe invisible qui tromperait la lecture. */
export function plainText(value, limit = 4000) {
  // Les liants des emojis et des écritures jointes restent ; les autres signes sans dessin partent.
  let text = squeezed(String(value ?? '').toWellFormed().normalize('NFC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029]/gu, ' ')
    .replace(/[\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\u{e0000}-\u{e007f}]/gu, ''));
  // Retirer un morceau peut en former un autre : on recommence tant que cela change, puis les signes qui les forment partent.
  for (let turn = 0; ; turn += 1) {
    const next = withoutMarkup(text);
    if (next === text) break;
    text = next;
    if (turn === 8) { text = text.replace(/[<>]|:(?=\S)/gu, ' '); break; }
  }
  return text.replace(/[^\S\n]+/gu, ' ').replace(/ ?\n ?/gu, '\n').replace(/\n{3,}/gu, '\n\n').trim().slice(0, limit).toWellFormed().trim();
}

export const plainLine = (value, limit) => plainText(value, 4000).replace(/\s+/gu, ' ').replace(/^(?:#+|[-•]) /u, '').slice(0, limit).toWellFormed().trim();

/** Estimation prudente : un modèle français compte un jeton pour trois à quatre lettres, et jusqu’à un par signe ailleurs. */
export function estimatedTokens(text) {
  let latin = 0;
  let other = 0;
  for (const sign of text) if (sign < '\u0250' || sign >= '\u2010' && sign <= '\u2030') latin += 1; else other += 1;
  return Math.ceil(latin / 3 + other);
}

/** Le premier objet JSON d’une réponse, même entourée d’une phrase ou d’un bloc de code. */
export function firstJson(text) {
  const start = text.indexOf('{');
  if (start < 0) return undefined;
  let depth = 0;
  let quoted = false;
  for (let index = start; index < text.length; index += 1) {
    const sign = text[index];
    if (quoted) {
      if (sign === '\\') index += 1;
      else if (sign === '"') quoted = false;
    } else if (sign === '"') quoted = true;
    else if (sign === '{') depth += 1;
    else if (sign === '}' && !--depth) {
      try {
        const value = JSON.parse(text.slice(start, index + 1));
        return value && typeof value === 'object' ? value : undefined;
      } catch { return undefined; }
    }
  }
  return undefined;
}
