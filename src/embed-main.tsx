import { createRoot } from 'react-dom/client';
import './app.css';

const container = document.getElementById('root');
if (!container) throw new Error('Le conteneur de la publication est indisponible.');
const root = createRoot(container);
const target = /^\/embed\/(?:(live)\/)?([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/u.exec(window.location.pathname);
const live = target?.[1] === 'live';
const id = target?.[2];
const fragment = new URLSearchParams(window.location.hash.slice(1));
const token = fragment.size === 1 ? fragment.get('publication') : null;
window.history.replaceState(window.history.state, '', window.location.pathname);

function unavailable() {
  root.render(<main className="loading-page"><p role="alert">Cette publication n’est plus accessible.</p></main>);
}

if (window.self === window.top || !id || !token || !/^[A-Za-z0-9_-]{43}$/u.test(token)) unavailable();
else {
  root.render(<main className="loading-page"><p role="status">Ouverture de la publication…</p></main>);
  void import('./BoardEmbed').then(({ default: BoardEmbed }) => root.render(<BoardEmbed id={id} token={token} live={live}/>)).catch(unavailable);
}
