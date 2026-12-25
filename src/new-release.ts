import { commentsTyped } from './board-panels/comment-drafts.ts';

/**
 * Une page ouverte apprend qu’une version plus récente est servie, sans rien demander d’autre que la page d’accueil. Les fichiers de l’interface
 * portent leur empreinte : si l’accueil en nomme un que cette page n’a pas chargé, l’interface a changé.
 */
const assetName = /(?:src|href)="(\/assets\/[^"?#]+\.(?:js|css))"/gu;

/** Fichiers nommés par une page d’accueil. Vide : ce n’en est pas une, une page d’erreur du routeur par exemple. */
export const releaseAssets = (html: string) => [...new Set([...html.matchAll(assetName)].map(([, path]) => path))].sort();

/** Ce que l’accueil sert et que cette page n’a pas, ou `null`. La page peut avoir chargé d’autres fichiers depuis. */
export function otherRelease(served: string[], loaded: Iterable<string>) {
  const known = new Set(loaded);
  return served.some(path => !known.has(path)) ? served.join() : null;
}

/**
 * Pendant une mise à jour, les deux versions répondent tour à tour : une page neuve servie par un ancien pod ne doit pas s’annoncer dépassée.
 * Il faut donc deux relevés de suite, à un intervalle entier, qui nomment la même autre version.
 */
export function createReleaseWatch() {
  let seen: string | null = null;
  return (other: string | null) => {
    const confirmed = other !== null && other === seen;
    seen = other;
    return confirmed;
  };
}

function loadedAssets() {
  return [...document.querySelectorAll<HTMLElement>('script[src],link[href]')].map(element => new URL(element.getAttribute('src') ?? element.getAttribute('href') ?? '', location.href).pathname);
}

const interval = 10 * 60_000;

/** Fichiers nommés par l’accueil que le service donne en ce moment ; `null` s’il ne répond pas. */
async function servedAssets() {
  try {
    // Sans cookie : ni session à lire, ni pod attitré.
    const response = await fetch('/', { cache: 'no-store', credentials: 'omit', headers: { Accept: 'text/html' }, signal: AbortSignal.timeout(20_000) });
    const served = response.ok ? releaseAssets(await response.text()) : [];
    return served.length ? served : null;
  } catch { return null; }
}

/** Un fichier peut manquer dès l’ouverture, avant que l’annonce soit affichée : écouté dès la lecture de ce script, et gardé jusque-là. */
let missedEarly = false;
const early = () => { missedEarly = true; };
if (typeof window !== 'undefined') window.addEventListener('vite:preloadError', early);

/** `announce` : une version plus récente est confirmée, ou un fichier de cette page n’est plus servi. */
export function watchRelease(announce: () => void) {
  const observe = createReleaseWatch();
  let timer = 0;
  let last = Date.now();
  let checking = false;
  let told = false; // Une fois suffit : ensuite, seul un fichier manquant fait revenir l’annonce.
  async function check() {
    if (checking || told) return;
    checking = true;
    last = Date.now();
    const served = await servedAssets();
    checking = false;
    if (served && observe(otherRelease(served, loadedAssets()))) { told = true; return announce(); }
    plan();
  }
  // Décalé au hasard : des milliers de pages rouvertes ensemble après une mise à jour ne reviennent pas ensemble.
  function plan() {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { if (document.visibilityState === 'visible') void check(); }, interval * (1 + Math.random() / 5));
  }
  // Vite le signale aussi quand le réseau manque : seul un service qui répond rend le rechargement utile.
  const missing = () => { void servedAssets().then(served => { if (served) announce(); }); };
  const shown = () => { if (document.visibilityState === 'visible') { if (Date.now() - last >= interval) void check(); else plan(); } };
  window.removeEventListener('vite:preloadError', early);
  window.addEventListener('vite:preloadError', missing);
  if (missedEarly) { missedEarly = false; missing(); }
  document.addEventListener('visibilitychange', shown);
  plan();
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener('vite:preloadError', missing);
    document.removeEventListener('visibilitychange', shown);
  };
}

/**
 * Champs où la personne a écrit et qui sont encore là, remplis. La saisie sur le tableau n’en fait pas partie : elle s’enregistre en se fermant.
 * Quitter la page n’avertit pas pour eux, un commentaire commencé par exemple, et rien ne les garde.
 */
const typed = new Set<HTMLElement>();
export function watchTyping() {
  const note = ({ target }: Event) => { if (target instanceof HTMLElement && !target.closest('.canevif-canvas__editor')) typed.add(target); };
  document.addEventListener('input', note, true);
  return () => document.removeEventListener('input', note, true);
}
function writingLeft() {
  for (const field of typed) if (!field.isConnected) typed.delete(field);
  return [...typed].some(field => (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : field.textContent ?? '').trim());
}

/** Pose aussi la question que le navigateur poserait en quittant la page : un travail pas encore enregistré répond non, sans boîte de dialogue. */
export const mayReload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true })) && !writingLeft() && !commentsTyped();
export const serviceAnswers = async () => await servedAssets() !== null;
