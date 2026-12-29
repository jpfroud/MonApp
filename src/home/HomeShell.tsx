import { Menu, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Mark } from '../ui';
import { useCompactHome } from '../use-compact-board';
import './home.css';
import { t } from '../i18n/text.ts';

/** Coquille de l’accueil : barre du haut, colonne de gauche et contenu. Sur un écran étroit, la colonne s’ouvre par-dessus. */
export default function HomeShell({ place, search, actions, sidebar, navigation = t('Navigation de l’accueil'), compactCreate, goHome, onKeyDown, children }: {
  /** Page affichée : le focus suit son titre quand la commande utilisée a disparu, ou est cachée, avec la précédente. */ place: string;
  search: ReactNode; actions: ReactNode; /** Nom de la colonne pour les lecteurs d’écran. */ navigation?: string; sidebar: (close: () => void) => ReactNode; compactCreate: ReactNode;
  goHome: () => void; onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void; children: ReactNode;
}) {
  const compact = useCompactHome();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const side = useRef<HTMLElement>(null);
  const main = useRef<HTMLElement>(null);
  const shown = useRef(place);
  const drawer = compact && open;
  useEffect(() => { if (!compact) setOpen(false); }, [compact]);
  useEffect(() => {
    if (drawer) side.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }, [drawer]);
  // Avec l’affichage : plus tard, `keep-focus` aurait déjà donné le clavier à un bouton voisin de celui qui est parti.
  useLayoutEffect(() => {
    if (shown.current === place) return;
    shown.current = place;
    const focused = document.activeElement;
    const title = (focused === document.body || focused?.closest('[hidden]')) && main.current?.querySelector('h1');
    if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }); }
  }, [place]);
  const close = () => {
    if (!drawer) return;
    // Le bouton est inerte tant que la colonne est ouverte : il faut la fermer avant de lui rendre le focus.
    flushSync(() => setOpen(false));
    opener.current?.focus({ preventScroll: true });
  };

  return <div className="library-page home" onKeyDown={event => {
    if (drawer && event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); close(); return; }
    onKeyDown?.(event);
  }}>
    <header className="home-bar" inert={drawer}>
      {compact && <button ref={opener} type="button" className="home-icon" aria-label={t('Ouvrir la navigation')} aria-expanded={open}
        onClick={() => setOpen(true)}><Menu size={20} aria-hidden="true"/></button>}
      <button type="button" className="home-brand" aria-label={t('Canevif, retour à l’accueil')} onClick={goHome}><Mark/><strong>Canevif</strong></button>
      <div className="home-bar-search">{search}</div>
      <div className="home-bar-actions">{actions}</div>
    </header>
    {drawer && <div className="home-veil" onClick={close}/>}
    <nav ref={side} className="home-side" aria-label={navigation} data-open={drawer || undefined} inert={compact && !open}>
      {compact && <button type="button" className="home-icon home-side-close" aria-label={t('Fermer la navigation')} onClick={close}><X size={20} aria-hidden="true"/></button>}
      {sidebar(close)}
    </nav>
    <main ref={main} className="library-main home-main" inert={drawer}>{children}</main>
    {compact && compactCreate && <div className="home-compact-create" inert={drawer}>{compactCreate}</div>}
  </div>;
}
