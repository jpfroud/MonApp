const sign = /^[?!:;]+$/u;

/**
 * En français, une espace précède « ? », « ! », « : » et « ; » : la coupure de ligne pourrait y laisser le signe seul. Il suit donc
 * son mot. `join` réunit le mot, l’espace et le signe, ou rend undefined s’ils ne tiennent pas sur une ligne : ils se coupent alors
 * comme avant.
 */
export function keepSigns<Token>(tokens: readonly Token[], textOf: (token: Token) => string, join: (word: Token, space: Token, sign: Token) => Token | undefined): readonly Token[] {
  if (!tokens.some((token, index) => index > 1 && sign.test(textOf(token)))) return tokens;
  const kept: Token[] = [];
  for (const token of tokens) {
    const space = kept.at(-1), word = kept.at(-2);
    const joined = word !== undefined && space !== undefined && /^ $/u.test(textOf(space)) && textOf(word).trim() && sign.test(textOf(token))
      ? join(word, space, token) : undefined;
    if (joined === undefined) kept.push(token);
    else kept.splice(-2, 2, joined);
  }
  return kept;
}

/** Pour un fichier dont un autre logiciel coupera les lignes : une espace insécable y tient lieu de la même règle. */
export const withFixedSigns = (text: string) => text.replace(/(?<=[^ \t]) (?=[?!:;]+(?:[ \t]|$))/gmu, '\u00a0');

export const keepTextSigns = (tokens: readonly string[], fits: (text: string) => boolean) =>
  keepSigns(tokens, token => token, (...parts) => fits(parts.join('')) ? parts.join('') : undefined);
