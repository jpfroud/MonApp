import './abort-signals.ts';
import './former-storage.ts';
import { createRoot } from 'react-dom/client';
import './app.css';
import { startLanguage } from './i18n/language.ts';
import { t } from './i18n/text.ts';

const container = document.getElementById('root');
if (!container) throw new Error('Le conteneur de la publication est indisponible.'); // hors traduction : page mal livrée, lue dans la console.
const root = createRoot(container);
const target = /^\/embed\/(?:(live)\/)?([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/u.exec(window.location.pathname);
const live = target?.[1] === 'live';
const id = target?.[2];
const fragment = new URLSearchParams(window.location.hash.slice(1));
const token = fragment.size === 1 ? fragment.get('publication') : null;
window.history.replaceState(window.history.state, '', window.location.pathname);

function unavailable() {
  root.render(<main className="loading-page"><p role="alert">{t('Cette publication n’est plus accessible.')}</p></main>);
}

/** Un cadre d’un autre site ne reçoit pas le choix gardé par Canevif : le navigateur décide alors, et le français reste tant que l’anglais est inachevé. */
void startLanguage().then(async () => {
  document.title = t('Publication Canevif');
  if (window.self === window.top || !id || !token || !/^[A-Za-z0-9_-]{43}$/u.test(token)) return unavailable();
  root.render(<main className="loading-page"><p role="status">{t('Ouverture de la publication…')}</p></main>);
  const { default: BoardEmbed } = await import('./BoardEmbed');
  root.render(<BoardEmbed id={id} token={token} live={live}/>);
}).catch(unavailable);
