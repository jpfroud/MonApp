import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import './board-options-menu.css';

type BoardOptionsGroup = { label: string; icon: ReactNode; actions: ReactNode };

export default function BoardOptionsMenu({ shortcuts, groups, account, dismiss }: {
  shortcuts: ReactNode;
  groups: (BoardOptionsGroup | false)[];
  account: ReactNode;
  dismiss: () => void;
}) {
  const [selected, setSelected] = useState<string>();
  const panel = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const groupButtons = useRef(new Map<string, HTMLButtonElement>());
  const lastGroup = useRef<string>(undefined);
  const visibleGroups = groups.filter(group => group !== false);
  const active = visibleGroups.find(group => group.label === selected);
  const label = active?.label;

  useLayoutEffect(() => {
    if (!panel.current) return;
    panel.current.scrollTop = 0;
    if (label) {
      back.current?.focus({ preventScroll: true });
    } else {
      const previous = lastGroup.current && groupButtons.current.get(lastGroup.current);
      (previous || panel.current.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus({ preventScroll: true });
      lastGroup.current = undefined;
      if (selected !== undefined) setSelected(undefined);
    }
  }, [label, selected]);

  return <>
    <button type="button" className="menu-scrim" tabIndex={-1} aria-label="Fermer les options" onClick={dismiss}/>
    <div ref={panel} id="board-options-panel" className="board-menu board-options-menu" role="region"
      aria-label={label ?? 'Options du tableau'} onKeyDown={event => {
        event.stopPropagation();
        if (event.key !== 'Escape') return;
        event.preventDefault();
        if (active) setSelected(undefined);
        else dismiss();
      }}>
      {active ? <>
        <div className="board-options-menu__heading">
          <button type="button" ref={back} aria-label="Retour aux options du tableau" onClick={() => setSelected(undefined)}>
            <span className="board-options-menu__chevron board-options-menu__chevron--back" aria-hidden="true"/> Retour
          </button>
          <strong>{active.label}</strong>
        </div>
        {active.actions}
      </> : <>
        {shortcuts}
        <hr/>
        {visibleGroups.map(group => <button key={group.label} type="button" ref={node => {
          if (node) groupButtons.current.set(group.label, node);
          else groupButtons.current.delete(group.label);
        }} onClick={() => {
          lastGroup.current = group.label;
          setSelected(group.label);
        }}>{group.icon} {group.label}<span className="board-options-menu__chevron" aria-hidden="true"/></button>)}
        <hr/>
        {account}
      </>}
    </div>
  </>;
}
