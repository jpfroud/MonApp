/** Langue de repli choisie par l’exploitation, pour un navigateur dont aucune langue n’est offerte. Sans réglage : l’anglais. */
export function fallbackLanguage(env) {
  const value = env.CANEVIF_DEFAULT_LANGUAGE;
  if (value === undefined || value === '') return undefined;
  if (!/^[a-z]{2,3}$/u.test(value)) throw new Error('CANEVIF_DEFAULT_LANGUAGE must be a language code, like fr or en.');
  return value;
}

/** Donné avec la page elle-même : elle le lit avant de s’afficher, sans une requête de plus. */
export const fallbackLanguageCookie = (language, secure) =>
  `canevif_fallback_language=${language ?? ''}; Path=/; Max-Age=${language ? 86400 : 0}; SameSite=Lax${secure ? '; Secure' : ''}`;

const offered = ['fr', 'en'];
/**
 * Langue d’une demande. `page` : elle vient d’une page, qui traduit elle-même ce qu’elle reçoit, même si elle a omis sa langue,
 * comme le fait en français une page d’avant la 1.0.12. Sans l’en-tête, la langue est celle que la page choisirait
 * (src/i18n/choose.ts) : le cookie de la personne, puis son navigateur, puis l’exploitation, puis l’anglais.
 */
export function askedLanguage({ headers }, fallback) {
  if (headers['x-canevif-language']) return { language: headers['x-canevif-language'], page: true };
  const page = ['x-canevif-account', 'x-canevif-visit', 'sec-fetch-site'].some(name => headers[name] !== undefined);
  const chosen = /(?:^|; )canevif_language=(\w+)/u.exec(headers.cookie ?? '')?.[1];
  const wanted = (headers['accept-language'] ?? '').split(',')
    .map(part => ({ code: part.trim().split(/[-;]/u)[0].toLowerCase(), weight: Number(/;\s*q=([\d.]+)/u.exec(part)?.[1] ?? 1) }))
    .sort((first, second) => second.weight - first.weight).find(({ code }) => offered.includes(code))?.code;
  return { language: [chosen, wanted, fallback].find(code => offered.includes(code)) ?? 'en', page };
}
