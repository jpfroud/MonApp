/** Choix de la langue, sans page ni catalogue : ce que les essais vérifient. */
export interface OfferedLanguage {
  code: string;
  /** Son nom dans sa propre langue. */
  name: string;
  /** Format des dates et des nombres quand le navigateur ne précise pas de région. */
  locale: string;
  /** Présent tant qu’il reste du français : elle se choisit alors à la main et le dit, jamais d’office d’après le navigateur. Écrit dans cette langue. */
  unfinished?: { label: string; notice: string };
}

// hors traduction : une langue se nomme elle-même.
export const french: OfferedLanguage = { code: 'fr', name: 'Français', locale: 'fr-FR' };

const primary = (tag: string) => tag.toLowerCase().split('-')[0];
/** La langue offerte la plus proche de ce qu’un navigateur demande : « pt-BR » avant « pt », et le chinois traditionnel pour Taïwan et Hong Kong. */
function closest(tag: string, offered: readonly OfferedLanguage[]) {
  const wanted = tag.toLowerCase(), find = (code: string) => offered.find(item => item.code.toLowerCase() === code);
  const script = /^zh\b.*-(?:hant|tw|hk|mo)\b/u.test(wanted) ? 'zh-hant' : /^zh\b/u.test(wanted) ? 'zh-hans' : wanted;
  return find(wanted) ?? find(script) ?? find(primary(tag)) ?? offered.find(item => primary(item.code) === primary(tag));
}

/** Langues dont toute la page se lit de droite à gauche. */
export const readsFromRight = (code: string) => /^(?:ar|arc|ckb|dv|fa|he|ps|sd|ug|ur|yi)$/u.test(primary(code));

/** Le choix de la personne, sinon la première langue de son navigateur qui est prête, sinon le repli de l’exploitation, sinon l’anglais. */
export function pickLanguage({ chosen, preferred, fallback, offered }: {
  chosen?: string; preferred: readonly string[]; fallback?: string; offered: readonly OfferedLanguage[];
}): OfferedLanguage {
  const find = (code: string | undefined) => offered.find(item => item.code === code);
  const fromBrowser = () => preferred.map(tag => closest(tag, offered.filter(item => !item.unfinished))).find(Boolean);
  return find(chosen) ?? fromBrowser() ?? find(fallback) ?? find('en') ?? french;
}

/** Une personne d’Irlande et une autre des États-Unis lisent le même anglais, pas les mêmes dates. Le français garde son format. */
export function regionalLocale(language: OfferedLanguage, preferred: readonly string[]) {
  if (language.code === french.code) return french.locale;
  // Qui lit d’abord une autre langue choisit l’anglais, pas les dates américaines que son navigateur ajoute.
  if (!preferred[0] || primary(preferred[0]) !== primary(language.code)) return language.locale;
  return preferred.find(tag => tag.includes('-') && primary(tag) === primary(language.code)
    && Intl.DateTimeFormat.supportedLocalesOf(tag).length > 0) ?? language.locale;
}

export const readCookie = (cookies: string, name: string) => cookies.split('; ')
  .find(item => item.startsWith(`${name}=`))?.slice(name.length + 1);
