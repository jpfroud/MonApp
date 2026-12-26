import { useRef, useState, type ReactNode } from 'react';
import PanelSearch, { matchesSearch } from './PanelSearch';
import ToolPanel from './ToolPanel';

/** `words` : autres mots qui mènent à l’action dans la recherche du panneau. */
export type PanelAction = { id: string; label: string; hint?: string; words?: string; icon: ReactNode; opensDialog?: boolean; disabled?: boolean; run: (trigger: HTMLButtonElement) => void };

export function PanelActionList({ actions }: { actions: PanelAction[] }) {
  return <div className="tool-panel__list">
    {actions.map(({ id, label, hint, icon, opensDialog, disabled, run }) => <button key={id} type="button" className="tool-panel__action"
      aria-haspopup={opensDialog ? 'dialog' : undefined} disabled={disabled} onClick={event => run(event.currentTarget)}>
      {icon}<span>{label}{hint && <small>{hint}</small>}</span>
    </button>)}
  </div>;
}

/** Panneau composé de groupes d’actions : « Importer » et « Plus d’outils ». */
export default function ActionsPanel({ id, title, hint, search, groups, close }: {
  id: string;
  title: string;
  hint?: string;
  /** Champ de recherche au-dessus de la liste. */
  search?: { label: string; placeholder: string; empty: string };
  groups: { label?: string; actions: PanelAction[] }[];
  close: () => void;
}) {
  const [query, setQuery] = useState('');
  const body = useRef<HTMLDivElement>(null);
  const first = () => body.current?.querySelector<HTMLButtonElement>('.tool-panel__action:enabled');
  const found = query.trim() ? groups.map(group => ({ ...group, actions: group.actions.filter(({ label, hint, words }) => matchesSearch(`${label} ${hint ?? ''} ${words ?? ''}`, query)) })) : groups;
  const none = !found.some(({ actions }) => actions.length);
  return <ToolPanel id={id} title={title} hint={hint} close={close}>
    {search && <PanelSearch label={search.label} placeholder={search.placeholder} value={query} change={setQuery} onKeyDown={event => {
      if (event.key !== 'ArrowDown' && (event.key !== 'Enter' || !query.trim() || event.repeat)) return;
      event.preventDefault();
      if (event.key === 'Enter') first()?.click();
      else first()?.focus();
    }}/>}
    <div className="tool-panel__body" ref={body}>
      {search && <p role="status" className={none ? 'tool-panel__empty' : 'sr-only'}>{none ? search.empty : ''}</p>}
      {found.filter(({ actions }) => actions.length).map(({ label, actions }, index) => label
        ? <section key={label} className="tool-panel__group" aria-label={label}><h3>{label}</h3><PanelActionList actions={actions}/></section>
        : <PanelActionList key={index} actions={actions}/>)}
    </div>
  </ToolPanel>;
}
