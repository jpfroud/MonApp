/** Langue de repli choisie par l’exploitation, pour un navigateur dont aucune langue n’est offerte. Sans réglage : le français. */
export function fallbackLanguage(env) {
  const value = env.CANEVIF_DEFAULT_LANGUAGE;
  if (value === undefined || value === '') return undefined;
  if (!/^[a-z]{2,3}$/u.test(value)) throw new Error('CANEVIF_DEFAULT_LANGUAGE doit être un code de langue, comme fr ou en.');
  return value;
}

/** Donné avec la page elle-même : elle le lit avant de s’afficher, sans une requête de plus. */
export const fallbackLanguageCookie = (language, secure) =>
  `canevif_fallback_language=${language ?? ''}; Path=/; Max-Age=${language ? 86400 : 0}; SameSite=Lax${secure ? '; Secure' : ''}`;
