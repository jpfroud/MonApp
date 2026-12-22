import type { ReactNode } from 'react';
import ToolPanel from './ToolPanel';

export type PanelAction = { id: string; label: string; hint?: string; icon: ReactNode; opensDialog?: boolean; disabled?: boolean; run: (trigger: HTMLButtonElement) => void };

export function PanelActionList({ actions }: { actions: PanelAction[] }) {
  return <div className="tool-panel__list">
    {actions.map(({ id, label, hint, icon, opensDialog, disabled, run }) => <button key={id} type="button" className="tool-panel__action"
      aria-haspopup={opensDialog ? 'dialog' : undefined} disabled={disabled} onClick={event => run(event.currentTarget)}>
      {icon}<span>{label}{hint && <small>{hint}</small>}</span>
    </button>)}
  </div>;
}

/** Panneau composé de groupes d’actions : « Importer » et « Plus d’outils ». */
export default function ActionsPanel({ id, title, hint, groups, close }: {
  id: string;
  title: string;
  hint?: string;
  groups: { label?: string; actions: PanelAction[] }[];
  close: () => void;
}) {
  return <ToolPanel id={id} title={title} hint={hint} close={close}>
    <div className="tool-panel__body">
      {groups.filter(({ actions }) => actions.length).map(({ label, actions }, index) => label
        ? <section key={label} className="tool-panel__group" aria-label={label}><h3>{label}</h3><PanelActionList actions={actions}/></section>
        : <PanelActionList key={index} actions={actions}/>)}
    </div>
  </ToolPanel>;
}
