import { french, pickLanguage, readCookie, readsFromRight, regionalLocale, type OfferedLanguage } from './choose.ts';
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

let started: Promise<void> | undefined;
/** À attendre avant de charger l’application : ses modules lisent la langue en se chargeant. Une seule fois, même demandé à plusieurs endroits. */
export const startLanguage = () => started ??= readLanguage();
async function readLanguage() {
  const cookies = readableCookies();
  const wanted = pickLanguage({
    chosen: readCookie(cookies, chosenCookie), fallback: readCookie(cookies, fallbackCookie),
    preferred: navigator.languages, offered: offeredLanguages,
  });
  document.documentElement.lang = wanted.code;
  if (readsFromRight(wanted.code)) document.documentElement.dir = 'rtl';
  if (wanted.code === french.code) return;
  const load = () => Promise.all(Object.entries(files).filter(([path]) => folder(path) === wanted.code).map(([, read]) => read()));
  try {
    // Un fichier perdu en route se redemande une fois.
    const catalogues = await load().catch(async () => { await new Promise(resume => { setTimeout(resume, 1000); }); return load(); });
    current = wanted;
    installTexts({ language: wanted.code, locale: regionalLocale(wanted, navigator.languages), catalogues });
    // Les modules partagés avec le serveur disent leurs refus par `say` et `spokenError`.
    speakWith(message => typeof message === 'string' ? sentence(message) : serverText({ phrase: message }) ?? String(message));
  } catch {
    // Sans ses textes, la page entière reste en français plutôt qu’à moitié traduite. Elle le dit, en anglais : rien d’autre n’a pu venir.
    document.documentElement.lang = french.code;
    document.documentElement.removeAttribute('dir');
    document.body.append(missingNotice());
  }
}

/** Écrit à la main : ni catalogue, ni composant n’est encore là. */
function missingNotice() {
  const notice = Object.assign(document.createElement('div'), { lang: 'en' });
  notice.setAttribute('role', 'status');
  notice.style.cssText = 'position:fixed;inset:auto 12px 12px;z-index:2147483647;width:fit-content;max-width:min(520px,100vw - 24px);box-sizing:border-box;padding:10px 14px;border-radius:9px;background:#152437;color:#fff;font:14px/1.5 system-ui,sans-serif';
  const act = (text: string, work: () => void) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: text, onclick: work });
    button.style.cssText = 'margin:0 8px 0 0;min-height:32px;padding:0 10px;border:0;border-radius:7px;background:#fff;color:#152437;font:inherit';
    return button;
  };
  // hors traduction : c’est la traduction qui manque.
  notice.append('Canevif could not load its English texts, so this page is in French. ', act('Reload', () => window.location.reload()), act('Close', () => notice.remove()));
  return notice;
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
