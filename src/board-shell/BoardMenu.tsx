import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import './board-menu.css';
import { t } from '../i18n/text.ts';

export type BoardMenuAction = {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  title?: string;
  opensDialog?: boolean;
  /** Une phrase sous le nom, hors du nom accessible. */
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Réglage à cocher : le menu reste ouvert pour en changer plusieurs. */
  checked?: boolean;
  /** Coché tant que son volet est ouvert : choisir ferme quand même le menu. */
  closes?: boolean;
  badge?: ReactNode;
  run: () => void;
};
export type BoardMenuGroup = { label: string; icon?: ReactNode; note?: ReactNode; content?: ReactNode; items: BoardMenuSection[] };
export type BoardMenuSection = (BoardMenuAction | BoardMenuGroup | false | null | undefined)[];

const isGroup = (entry: BoardMenuAction | BoardMenuGroup): entry is BoardMenuGroup => 'items' in entry;
const visibleEntries = (sections: BoardMenuSection[]) => sections
  .map(section => section.filter(entry => entry !== false && entry != null)).filter(section => section.length > 0);

/**
 * Menu du titre : actions courantes, puis sous-menus ouverts à côté de la liste.
 * Sur un écran étroit, le sous-menu prend la place de la liste.
 */
export default function BoardMenu({ sections, dismiss }: { sections: BoardMenuSection[]; dismiss: (restoreFocus: boolean) => void }) {
  const [selected, setSelected] = useState<{ label: string; focus: boolean }>();
  const list = useRef<HTMLDivElement>(null);
  const flyout = useRef<HTMLDivElement>(null);
  const groupButtons = useRef(new Map<string, HTMLButtonElement>());
  const hover = useRef(0);
  const hintId = useId();
  const shown = visibleEntries(sections);
  const active = shown.flat().filter(isGroup).find(group => group.label === selected?.label);
  const label = active?.label;
  const focusFlyout = selected?.focus;

  useLayoutEffect(() => { list.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true }); }, []);
  useEffect(() => () => window.clearTimeout(hover.current), []);

  useLayoutEffect(() => {
    const element = flyout.current;
    const trigger = label ? groupButtons.current.get(label) : undefined;
    if (!element || !trigger) return;
    // Aligné sur son entrée, remonté si le bas de la fenêtre l’exige.
    element.style.marginTop = '0px';
    const bounds = element.getBoundingClientRect();
    const wanted = trigger.getBoundingClientRect().top - bounds.top - 6;
    element.style.marginTop = `${Math.max(0, Math.min(wanted, window.innerHeight - 12 - bounds.top - bounds.height))}px`;
    if (focusFlyout) element.querySelector<HTMLButtonElement>('button:enabled:not([data-back])')?.focus({ preventScroll: true });
  }, [label, focusFlyout]);

  function back() {
    const trigger = label ? groupButtons.current.get(label) : undefined;
    setSelected(undefined);
    // Le bouton est masqué tant que le sous-menu occupe toute la largeur.
    if (trigger) requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    const inFlyout = flyout.current?.contains(event.target as Node) ?? false;
    if (event.key === 'Escape' || (event.key === 'ArrowLeft' && inFlyout)) {
      event.preventDefault();
      if (active) back();
      else if (event.key === 'Escape') dismiss(true);
      return;
    }
    if (event.key === 'ArrowRight' && !inFlyout) {
      const group = event.target instanceof HTMLElement ? event.target.dataset.group : undefined;
      if (!group) return;
      event.preventDefault();
      setSelected({ label: group, focus: true });
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step && event.key !== 'Home' && event.key !== 'End') return;
    const column = inFlyout ? flyout.current : list.current;
    const buttons = Array.from(column?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? []);
    const index = buttons.findIndex(button => button === event.target);
    if (index < 0) return;
    event.preventDefault();
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + step + buttons.length) % buttons.length;
    buttons[target].focus();
  }

  const renderSections = (content: (BoardMenuAction | BoardMenuGroup)[][]) => content.map((section, index) =>
    <div key={index} className="board-menu__section">{section.map(entry => {
      if (isGroup(entry)) {
        const expanded = entry.label === label;
        return <button key={entry.label} type="button" data-group={entry.label} aria-expanded={expanded} ref={node => {
          if (node) groupButtons.current.set(entry.label, node);
          return () => { groupButtons.current.delete(entry.label); };
        }} onPointerEnter={event => {
          if (event.pointerType !== 'mouse') return;
          window.clearTimeout(hover.current);
          if (!expanded) hover.current = window.setTimeout(() => setSelected({ label: entry.label, focus: false }), 110);
        }} onPointerLeave={() => window.clearTimeout(hover.current)} onClick={() => {
          window.clearTimeout(hover.current);
          setSelected({ label: entry.label, focus: true });
        }}>{entry.icon}<span>{entry.label}</span><i className="board-menu__chevron" aria-hidden="true"/></button>;
      }
      const { label: name, icon, shortcut, title, hint, opensDialog, danger, disabled, checked, closes, badge, run } = entry;
      return <button key={name} type="button" title={title} disabled={disabled} aria-haspopup={opensDialog ? 'dialog' : undefined} aria-describedby={hint ? `${hintId}-${name}`.replace(/\s/gu, '-') : undefined}
        aria-label={hint ? name : undefined} aria-pressed={checked} className={danger ? 'board-menu__danger' : undefined} aria-keyshortcuts={shortcut?.replace('Ctrl', 'Control').replace(t('Maj'), 'Shift')}
        onClick={() => {
          if (checked === undefined || closes) dismiss(false);
          run();
        }}>{checked === undefined ? icon : <span className="board-menu__check" aria-hidden="true"/>}<span>{name}{hint && <small id={`${hintId}-${name}`.replace(/\s/gu, '-')}>{hint}</small>}</span>{badge}
        {shortcut && <kbd aria-hidden="true">{shortcut}</kbd>}</button>;
    })}</div>);

  return <>
    <button type="button" className="menu-scrim" tabIndex={-1} aria-label={t('Fermer les options')} onClick={() => dismiss(true)}/>
    <div id="board-options-panel" className="board-menu" role="region" aria-label={label ?? t('Options du tableau')} data-flyout={active ? '' : undefined}
      onKeyDown={navigate}>
      <div ref={list} className="board-menu__card">{renderSections(shown)}</div>
      {active && <div ref={flyout} key={active.label} className="board-menu__card board-menu__flyout">
        <div className="board-menu__heading">
          <button type="button" data-back aria-label={t('Retour aux options du tableau')} onClick={back}>
            <i className="board-menu__chevron board-menu__chevron--back" aria-hidden="true"/><strong>{active.label}</strong>
          </button>
        </div>
        {active.content}
        {renderSections(visibleEntries(active.items))}
        {active.note && <p className="board-menu__note">{active.note}</p>}
      </div>}
    </div>
  </>;
}
