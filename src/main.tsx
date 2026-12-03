import { createRoot } from 'react-dom/client';
import { normalizeAudienceCode } from './activity-audience';
import './app.css';

const container = document.getElementById('root');

if (!container) {
  throw new Error('Le conteneur de Canevif est indisponible.');
}

const root = createRoot(container);
if (/^\/participer\/?$/u.test(window.location.pathname)) {
  const readCode = () => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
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
  root.render(<main className="loading-page"><p role="status">Ouverture de la participation…</p></main>);
  void import('./AudienceParticipation').then(({ default: AudienceParticipation }) => {
    render = initialCode => root.render(<AudienceParticipation initialCode={initialCode}/>);
    render(code);
  })
    .catch(() => root.render(<main className="loading-page"><p role="alert">La participation n’a pas pu être chargée.</p><a href="/participer">Réessayer</a></main>));
} else if (/^\/visiteur\/?$/u.test(window.location.pathname)) {
  const receivedLink = Boolean(window.location.hash);
  const tokens = new URLSearchParams(window.location.hash.slice(1)).getAll('visiteur');
  if (receivedLink) window.history.replaceState(window.history.state, '', '/visiteur');
  const token = tokens.length === 1 && /^[A-Za-z0-9_-]{43}$/u.test(tokens[0]) ? tokens[0] : null;
  root.render(<main className="loading-page"><p role="status">Ouverture du tableau…</p></main>);
  void import('./VisitorBoard').then(({ default: VisitorBoard }) => root.render(<VisitorBoard initialToken={token} invalidLink={receivedLink && token === null}/>))
    .catch(() => root.render(<main className="loading-page"><p role="alert">La visite n’a pas pu être chargée.</p><a href="/visiteur">Réessayer</a></main>));
} else {
  root.render(<main className="loading-page"><p role="status">Ouverture de Canevif…</p></main>);
  void import('./App').then(({ default: App }) => root.render(<App/>))
    .catch(() => root.render(<main className="loading-page"><p role="alert">Canevif n’a pas pu être chargé.</p><a href="/">Réessayer</a></main>));
}

if (import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {
    // The browser can keep using Canevif when installation is unavailable.
  });
}
