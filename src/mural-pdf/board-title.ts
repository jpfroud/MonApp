/** Mural nomme son export « Mots_du_titre_AAAA-MM-JJ_HH-MM-SS.pdf » ; le navigateur y ajoute « (1) ». Le titre seul fait un bon nom. */
export function boardTitle(fileName: string) {
  const whole = fileName.replace(/\.(?:pdf|csv|zip|txt)$/iu, '').replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/gu, ' ');
  const title = whole.replace(/[_ ]\d{4}-\d{2}-\d{2}[_ ]\d{2}-\d{2}-\d{2}(?: ?\(\d+\))?$/u, ''), dated = title !== whole;
  const words = (dated || !/\s/u.test(title.trim())) && /[^_]_[^_]/u.test(title) ? title.replaceAll('_', ' ') : title;
  return words.replace(/\s+/gu, ' ').trim().slice(0, 120).replace(/\p{Cs}/gu, '');
}
