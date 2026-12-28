const sign = /^(?:[?!:;]+|»[?!:;,.…)]*)$/u;
const opening = /^[(\[]?«$/u;
/** Au-delà, un mot ne se réunit plus à son signe. */
const longestKept = 200;

/**
 * En français, une espace précède « ? », « ! », « : », « ; » et « » », et suit « « » : la coupure de ligne pourrait y laisser le signe seul.
 * Il reste donc avec son mot. `join` réunit le mot, l’espace et le signe, ou rend undefined s’ils ne tiennent pas sur une ligne : ils se coupent alors
 * comme avant.
 */
export function keepSigns<Token>(tokens: readonly Token[], textOf: (token: Token) => string, join: (word: Token, space: Token, sign: Token) => Token | undefined): readonly Token[] {
  if (!tokens.some(token => sign.test(textOf(token)) || opening.test(textOf(token)))) return tokens;
  const kept: Token[] = [];
  for (const token of tokens) {
    const space = kept.at(-1), word = kept.at(-2);
    const joined = word !== undefined && space !== undefined && /^ $/u.test(textOf(space)) && textOf(word).length <= longestKept && textOf(word).trim()
      && (sign.test(textOf(token)) || opening.test(textOf(word)) && textOf(token).length <= longestKept)
      ? join(word, space, token) : undefined;
    if (joined === undefined) kept.push(token);
    else kept.splice(-2, 2, joined);
  }
  return kept;
}

/** Pour un fichier dont un autre logiciel coupera les lignes : une espace insécable y tient lieu de la même règle. */
export const withFixedSigns = (text: string) => text.replace(/(?<=[^ \t]) (?=(?:[?!:;]+|»[?!:;,.…)]*)(?:[ \t]|$))|(?<=(?:^|[ \t])[(\[]?«) (?=[^ \t])/gmu, '\u00a0');

/** En taille « Auto », part de la taille que le texte peut perdre pour ne pas laisser un signe seul. */
export const signShrink = 0.8;

/** `strand` signale un mot et son signe trop larges ensemble. */
export const keepTextSigns = (tokens: readonly string[], fits: (text: string) => boolean, strand?: () => void) =>
  keepSigns(tokens, token => token, (...parts) => {
    if (fits(parts.join(''))) return parts.join('');
    strand?.();
    return undefined;
  });
