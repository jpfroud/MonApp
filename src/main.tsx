import './abort-signals.ts';
import './former-storage.ts';
import { createRoot } from 'react-dom/client';
import { normalizeAudienceCode } from './activity-audience';
import { startLanguage } from './i18n/language.ts';
import { keepForReload, takeKept } from './i18n/reload-link.ts';
import { t } from './i18n/text.ts';
import NewRelease from './NewRelease.tsx';
import { watchBoardPlace } from './keyboard/board-keys.ts';
import { keepFocus } from './keyboard/keep-focus.ts';
import { readShortcutsInLatin } from './keyboard/latin-shortcuts.ts';
import { watchCompositionEnd } from './typing/composition-end.ts';
import { watchUnaskedClose } from './typing/unasked-close.ts';
import './app.css';
import './i18n/right-to-left.css';

// Lu par /reprise.js : dès maintenant, recharger perdrait le lien ou le code que cette page va retirer de son adresse.
document.documentElement.dataset.canevif = 'lance';
// Avant tout autre écouteur : une touche retenue ne doit atteindre personne.
watchCompositionEnd();
watchUnaskedClose();
readShortcutsInLatin();
watchBoardPlace();
keepFocus();
const container = document.getElementById('root');

if (!container) {
  throw new Error('Le conteneur de Canevif est indisponible.'); // hors traduction : page mal livrée, lue dans la console.
}

const root = createRoot(container);
/** Un fichier de la page n’est pas venu : réessayer la même adresse, et le même lien. */
const failed = (message: string, keep?: () => void) => root.render(<main className="loading-page"><p role="alert">{message}</p>
  <button type="button" className="button button-primary" onClick={() => { keep?.(); window.location.reload(); }}>{t('Réessayer')}</button></main>);
if (/^\/participer\/?$/u.test(window.location.pathname)) {
  const readCode = () => {
    const kept = takeKept();
    const fragment = new URLSearchParams(window.location.hash.slice(1) || (kept ?? ''));
    if (window.location.hash || window.location.search || window.location.pathname !== '/participer') {
      window.history.replaceState(window.history.state, '', '/participer');
    }
    return fragment.size === 1 ? normalizeAudienceCode(fragment.get('code')) : null;
  };
  let code = readCode();
  let render: ((initialCode: string | null) => void) | undefined;
  window.addEventListener('hashchange', () => {
    if (window.location.pathname !== '/participer' || !window.location.hash) return;
    code = readCode();
    render?.(code);
  });
  void startLanguage().then(() => {
    document.title = t('Canevif — Tableau blanc collaboratif');
    root.render(<main className="loading-page"><p role="status">{t('Ouverture de la participation…')}</p></main>);
    return import('./AudienceParticipation');
  }).then(({ default: AudienceParticipation }) => {
    render = initialCode => root.render(<AudienceParticipation initialCode={initialCode}/>);
    render(code);
  })
    .catch(() => failed(t('La participation n’a pas pu être chargée.'), () => { if (code) keepForReload({ code }); }));
} else if (/^\/visiteur\/?$/u.test(window.location.pathname)) {
  function readVisit() {
    const kept = takeKept();
    const received = window.location.hash.slice(1) || kept;
    const receivedLink = Boolean(window.location.hash || kept);
    const fragment = new URLSearchParams(received ?? '');
    const tokens = fragment.getAll('visiteur');
    const token = tokens.length === 1 && /^[A-Za-z0-9_-]{43}$/u.test(tokens[0]) ? tokens[0] : null;
    if (receivedLink) window.history.replaceState({ ...window.history.state, canevifVisitorLink: null }, '', '/visiteur');
    return { initialToken: token, boardId: token && fragment.get('tableau'), invalidLink: receivedLink && token === null, forgottenLink: !receivedLink && kept === '' };
  }
  let visit = readVisit();
  let mount = 0;
  let renderVisit: (() => void) | undefined;
  window.addEventListener('hashchange', () => {
    if (!/^\/visiteur\/?$/u.test(window.location.pathname) || !window.location.hash) return;
    visit = readVisit();
    mount++;
    renderVisit?.();
  });
  void startLanguage().then(() => {
    document.title = t('Canevif — Tableau blanc collaboratif');
    root.render(<main className="loading-page"><p role="status">{t('Ouverture du tableau…')}</p></main>);
    return import('./VisitorBoard');
  }).then(({ default: VisitorBoard }) => {
    renderVisit = () => root.render(<VisitorBoard key={mount} {...visit}/>);
    renderVisit();
  })
    .catch(() => failed(t('La visite n’a pas pu être chargée.'), () => {
      if (visit.initialToken) keepForReload({ visiteur: visit.initialToken, ...(visit.boardId && { tableau: visit.boardId }) });
    }));
} else if (/^\/aide\/?$/u.test(window.location.pathname)) {
  void startLanguage().then(() => {
    document.title = t('Aide de Canevif');
    root.render(<main className="loading-page"><p role="status">{t('Ouverture de l’aide…')}</p></main>);
    return import('./help/HelpPage');
  }).then(({ default: HelpPage }) => root.render(<HelpPage/>))
    .catch(() => root.render(<main className="loading-page"><p role="alert">{t('L’aide n’a pas pu être chargée.')}</p>
      <button type="button" className="text-button" onClick={() => window.location.reload()}>{t('Réessayer')}</button></main>));
} else {
  void startLanguage().then(() => {
    document.title = t('Canevif — Tableau blanc collaboratif');
    root.render(<main className="loading-page"><p role="status">{t('Ouverture de Canevif…')}</p></main>);
    return import('./App');
  }).then(({ default: App }) => root.render(<App/>))
    .catch(() => failed(t('Canevif n’a pas pu être chargé.')));
}

// À côté de l’application et dans le premier fichier chargé : l’annonce ne dépend ni d’elle, ni d’un fichier qui ne serait plus servi.
if (import.meta.env.PROD) {
  void startLanguage().then(() => createRoot(document.body.appendChild(document.createElement('div'))).render(<NewRelease/>)).catch(() => {});
}

if (import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {
    // The browser can keep using Canevif when installation is unavailable.
  });
}
