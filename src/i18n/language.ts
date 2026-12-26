import { french, pickLanguage, readCookie, regionalLocale, type OfferedLanguage } from './choose.ts';
import { speakWith } from '../../server/phrase.mjs';
import { installTexts, sentence, serverText, type Catalogue } from './text.ts';
import { installWords, type Words } from './words.ts';

/**
 * Une langue est un dossier de `src/i18n/` : `language.json` et ses catalogues. En ajouter une ne touche à aucun code.
 * Une seule se charge. Le choix tient dans un cookie, par navigateur, pour valoir avant la connexion et sans compte,
 * et pour que le serveur puisse le lire.
 */
const chosenCookie = 'canevif_language';
const fallbackCookie = 'canevif_fallback_language';
const folder = (path: string) => path.split('/')[1];

const described = import.meta.glob<Omit<OfferedLanguage, 'code'>>('./*/language.json', { eager: true, import: 'default' });
const files = import.meta.glob<Catalogue>(['./*/*.json', '!./*/language.json'], { import: 'default' });
const wordLists = import.meta.glob<Words>('./*/words/*.json', { import: 'default' });

export const offeredLanguages: readonly OfferedLanguage[] = [french,
  ...Object.entries(described).map(([path, language]) => ({ code: folder(path), ...language }))];

let current = french;
export const currentLanguage = () => current;

/** Un tableau intégré dans un cadre fermé n’a pas droit aux cookies : les lire y lève une erreur. */
function readableCookies() {
  try { return document.cookie; } catch { return ''; }
}

/** À attendre avant de charger l’application : ses modules lisent la langue en se chargeant. */
export async function startLanguage() {
  const cookies = readableCookies();
  const wanted = pickLanguage({
    chosen: readCookie(cookies, chosenCookie), fallback: readCookie(cookies, fallbackCookie),
    preferred: navigator.languages, offered: offeredLanguages,
  });
  if (wanted.code === french.code) return;
  try {
    const catalogues = await Promise.all(Object.entries(files).filter(([path]) => folder(path) === wanted.code).map(([, load]) => load()));
    current = wanted;
    installTexts({ language: wanted.code, locale: regionalLocale(wanted, navigator.languages), catalogues });
    // Les modules partagés avec le serveur disent leurs refus par `say` et `spokenError`.
    speakWith(message => typeof message === 'string' ? sentence(message) : serverText({ phrase: message }) ?? String(message));
    document.documentElement.lang = wanted.code;
  } catch { /* Sans ses textes, la page entière reste en français plutôt qu’à moitié traduite. */ }
}

/** À attendre avant de charger un module qui lit `words(list)`. En français, rien ne se charge. */
export async function loadWords(list: string) {
  const load = wordLists[`./${current.code}/words/${list}.json`];
  if (load) installWords(list, await load());
}

/** La page repart : tout ce qui est déjà écrit à l’écran change de langue d’un coup. */
export function changeLanguage(code: string) {
  document.cookie = `${chosenCookie}=${code}; Path=/; Max-Age=31536000; SameSite=Lax${window.location.protocol === 'https:' ? '; Secure' : ''}`;
  window.location.reload();
}
