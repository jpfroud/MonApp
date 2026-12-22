import { ChevronDown } from 'lucide-react';
import { Fragment, useEffect, useId, useRef, useState, type RefObject } from 'react';
import PanelSearch from '../board-shell/PanelSearch';
import { findShortcuts, keyName, shortcutSections, type ShortcutRights, type ShortcutTool } from './shortcuts';
import './shortcuts-panel.css';

const mac = /mac|iphone|ipad/iu.test(navigator.platform);
/** Rubriques laissées ouvertes, le temps de la visite. */
let lastOpened: ReadonlySet<string> = new Set(['general']);

const Keys = ({ value }: { value: string }) => value.split('`').map((part, index) => index % 2
  ? <kbd key={index}>{keyName(part, mac)}</kbd> : <Fragment key={index}>{part}</Fragment>);

/** Liste des raccourcis à côté du tableau, qui reste utilisable : on lit, on essaie. */
export default function ShortcutsPanel({ can, tools, heading }: {
  can: ShortcutRights;
  tools: readonly ShortcutTool[];
  /** Titre du volet, qui a le focus à l’ouverture. */
  heading: RefObject<HTMLHeadingElement | null>;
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

  return <div className="shortcuts-panel">
    <PanelSearch ref={search} label="Rechercher un raccourci" placeholder="Une action ou une touche" value={query} change={setQuery} onKeyDown={event => {
      if (event.key !== 'Escape' || !query) return;
      event.preventDefault();
      setQuery('');
    }}/>
    <p className="sr-only" role="status">{!searching ? '' : count > 1 ? `${count} raccourcis trouvés.` : count ? 'Un raccourci trouvé.' : ''}</p>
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
      {!count && <p className="shortcuts-panel__none" role="status">Aucun raccourci ne correspond.</p>}
    </div>
  </div>;
}
