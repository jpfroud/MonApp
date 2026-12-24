import { ChevronDown, ExternalLink } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import PanelSearch from '../board-shell/PanelSearch';
import { isBackToBoard } from '../keyboard/back-to-board';
import { helpAddress } from './help-address';
import { mac } from './key-names';
import { Keys } from './Keys';
import { findShortcuts, shortcutSections, type ShortcutRights, type ShortcutTool } from './shortcuts';
import './shortcuts-panel.css';
import { plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

/** Rubriques laissées ouvertes, le temps de la visite. */
let lastOpened: ReadonlySet<string> = new Set(['general']);

/** Liste des raccourcis à côté du tableau, qui reste utilisable : on lit, on essaie. */
export default function ShortcutsPanel({ can, tools, heading, close, focusBoard }: {
  can: ShortcutRights;
  tools: readonly ShortcutTool[];
  /** Titre du volet, qui a le focus à l’ouverture. */
  heading: RefObject<HTMLHeadingElement | null>;
  close: () => void;
  focusBoard: () => void;
}) {
  const id = useId();
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState(lastOpened);
  const searching = query.trim() !== '';
  const found = findShortcuts(shortcutSections(can, tools), query, mac);
  const count = found.reduce((total, { shortcuts }) => total + shortcuts.length, 0);

  useEffect(() => {
    // Au doigt, ce champ ouvrirait le clavier de l’écran. Arrivé après le volet, il ne reprend pas non plus un focus déjà parti ailleurs.
    if (document.activeElement === heading.current && !window.matchMedia('(pointer: coarse)').matches) search.current?.focus({ preventScroll: true });
  }, [heading]);

  function toggle(section: string) {
    const next = new Set(opened);
    if (!next.delete(section)) next.add(section);
    lastOpened = next;
    setOpened(next);
  }

  /** Les autres touches agissent sur le tableau, sans quitter la liste. */
  function keyDown(event: KeyboardEvent) {
    const { key, altKey, nativeEvent } = event;
    const typing = event.target === search.current;
    if (nativeEvent.isComposing) return;
    if (typing && isBackToBoard(nativeEvent)) focusBoard();
    else if (typing && key === '?' && !query) close();
    // Alt + ← ferait quitter le tableau. Retour arrière, pressé pour corriger une recherche, en supprimerait la sélection.
    else if (altKey && !mac ? key !== 'ArrowLeft' && key !== 'ArrowRight' : typing || key !== 'Delete' && key !== 'Backspace') return;
    event.preventDefault();
  }

  return <div className="shortcuts-panel" onKeyDown={keyDown}>
    <PanelSearch ref={search} label={t('Rechercher un raccourci')} placeholder={t('Une action ou une touche')} value={query} change={setQuery} onKeyDown={event => {
      if (event.key !== 'Escape' || !query) return;
      event.preventDefault();
      setQuery('');
    }}/>
    <p className={searching && !count ? 'shortcuts-panel__none' : 'sr-only'} role="status">
      {!searching ? '' : count ? plural(count, 'Un raccourci trouvé.', '{count} raccourcis trouvés.', { count }) : t('Aucun raccourci ne correspond.')}</p>
    <div className="shortcuts-panel__list">
      {found.map(({ id: section, title, hint, shortcuts }) => {
        const shown = searching || opened.has(section);
        return <section key={section} aria-labelledby={`${id}-${section}`}>
          <h3 id={`${id}-${section}`}>{searching ? title : <button type="button" aria-expanded={shown} onClick={() => toggle(section)}>
            {title}<ChevronDown size={16} aria-hidden="true"/></button>}</h3>
          {shown && <>
            {hint && !searching && <p>{hint}</p>}
            <dl>{shortcuts.map(({ label, keys }) => <div key={label}><dt>{label}</dt><dd><Keys value={keys}/></dd></div>)}</dl>
          </>}
        </section>;
      })}
    </div>
    <a className="shortcuts-panel__help" href={helpAddress()} target="_blank" rel="noopener">{rich('Ouvrir la documentation<span> dans un nouvel onglet</span>', { span: text => <span className="sr-only">{text}</span> })}<ExternalLink size={15} aria-hidden="true"/></a>
  </div>;
}
