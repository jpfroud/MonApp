/** Identifiant d’un émoji : ses codes en hexadécimal, sans le sélecteur de présentation, qui varie d’un clavier à l’autre. */
export const emojiId = (emoji: string) => [...emoji].flatMap(sign => sign === '\ufe0f' ? [] : [sign.codePointAt(0)!.toString(16)]).join('-');
