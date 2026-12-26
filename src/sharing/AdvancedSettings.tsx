import { useId, useRef, type ReactNode } from 'react';
import { t } from '../i18n/text.ts';

export type AdvancedTab = 'link' | 'invitations' | 'board';
const labels: Record<AdvancedTab, string> = { link: t('Lien visiteur'), invitations: t('Invitations'), board: t('Tableau') };
const tabs = Object.keys(labels) as AdvancedTab[];

/** Réglages avancés du partage en trois onglets. Chacun reste monté : une saisie commencée se retrouve en y revenant. */
export function AdvancedSettings({ tab, choose, children }: { tab: AdvancedTab; choose: (tab: AdvancedTab) => void; children: Record<AdvancedTab, ReactNode> }) {
  const id = useId();
  const buttons = useRef(new Map<AdvancedTab, HTMLButtonElement | null>());
  return <>
    <div className="share-tabs" role="tablist" aria-label={t('Réglages avancés')} onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const step = event.key === 'ArrowLeft' ? -1 : 1;
      const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[tabs.length - 1] : tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
      choose(next);
      buttons.current.get(next)?.focus();
    }}>{tabs.map(name => <button key={name} ref={element => { buttons.current.set(name, element); }} type="button" role="tab" id={`${id}-${name}`}
      aria-selected={tab === name} aria-controls={`${id}-${name}-panel`} tabIndex={tab === name ? 0 : -1} onClick={() => choose(name)}>{labels[name]}</button>)}</div>
    {tabs.map(name => <div key={name} className="share-advanced-content" role="tabpanel" id={`${id}-${name}-panel`} aria-labelledby={`${id}-${name}`} hidden={tab !== name}>{children[name]}</div>)}
  </>;
}
