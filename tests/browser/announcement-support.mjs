/** Annonce d’un objet du tableau : son type, sa couleur s’il en a une, son texte, puis sa position. */
export function announced(type, text) {
  const exact = text.replace(/[\\^$.*+?()[\]{}|]/gu, String.raw`\$&`);
  return new RegExp(`^${type}(?:, couleur [^.]+)?\\. ${exact}${/[.!?]$/u.test(text) ? '' : '\\.'} (?:.+\\. )?Position -?\\d+, -?\\d+\\.`, 'u');
}
