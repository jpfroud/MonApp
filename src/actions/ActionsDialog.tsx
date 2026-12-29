import { useId, useRef, useState } from 'react';
import { Dialog, Icon } from '../ui';
import { actionCategories, categoryLabels, type ActionCategory, type ActionItem } from './action-item';
import { recentActions, rememberAction } from './recent-actions';
import { findActions, offer, type OfferedAction } from './understand';
import './actions.css';
import { t } from '../i18n/text.ts';

// hors traduction : identifiant, affiché par `shownName`.
const frequent = 'Fréquentes';
const shownName = (name: string) => name === frequent ? t('Fréquentes') : categoryLabels[name as ActionCategory];
type Filter = typeof frequent | ActionCategory;
type Section = { title: string; actions: OfferedAction[] };

/** Fenêtre « Actions » : on y tape une demande courante, ou l’on parcourt une catégorie. */
export function ActionsDialog({ close, items, accountId }: { close: () => void; items: readonly ActionItem[]; accountId: string }) {
  const search = useRef<HTMLInputElement>(null);
  const list = useId();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>();
  const [selectedIndex, setSelectedIndex] = useState(0);
  /** Une ligne a été choisie avec les flèches. */
  const [moved, setMoved] = useState(false);
  const [refused, setRefused] = useState('');
  // Lues à l’ouverture : la liste ne bouge pas sous la main.
  const [recent] = useState(() => recentActions(items, accountId).map(({ item, amount }) => ({ label: item.label, amount })));

  const frequentActions = recent.flatMap(({ label, amount }) => {
    const item = items.find(other => other.label === label);
    return item ? [offer(item, item.amount && amount)] : [];
  });
  const asked = Boolean(query.trim());
  const pool = !filter ? items : filter === frequent ? frequentActions.map(({ item }) => item) : items.filter(({ group }) => group === filter);
  function sections(): Section[] {
    if (asked) {
      // La meilleure réponse passe devant ; sa catégorie reste d’un seul tenant, pour que les flèches suivent l’ordre affiché.
      const found = findActions(pool, query);
      return [...new Set(found.map(({ item }) => item.group))].map(title => ({ title, actions: found.filter(({ item }) => item.group === title) }));
    }
    if (filter === frequent) return [{ title: frequent, actions: frequentActions }];
    const first = filter ? [] : frequentActions;
    const shown = new Set(first.map(({ item }) => item));
    const rest = pool.filter(item => !shown.has(item)).map(item => offer(item));
    return [{ title: frequent, actions: first }, ...actionCategories.map(title => ({ title, actions: rest.filter(({ item }) => item.group === title) }))]
      .filter(({ actions }) => actions.length);
  }
  const shown = sections();
  const results = shown.flatMap(({ actions }) => actions);
  // Sans demande ni choix, aucune ligne n’est prête : Entrée ne relance pas la dernière commande par mégarde.
  const active = asked || moved ? Math.min(selectedIndex, results.length - 1) : -1;
  const ready = results[active];

  function restart() {
    setSelectedIndex(0);
    setMoved(false);
    setRefused('');
  }
  function choose(offered?: OfferedAction) {
    if (!offered) return;
    if (offered.unavailable) {
      setSelectedIndex(results.indexOf(offered));
      setMoved(true);
      setRefused(offered.unavailable);
      return;
    }
    rememberAction(offered, accountId);
    close();
    if (offered.item.amount) offered.item.amount.run(offered.amount!);
    else offered.item.action();
  }

  return <Dialog title={t('Actions')} icon="search" onClose={close} initialFocus={search}>
    <label className="panel-search"><Icon name="search" size={16}/><input ref={search} type="search" aria-label={t('Rechercher une action')} placeholder={t('Ajouter 10 post-it, minuteur 5 minutes…')}
      autoComplete="off" value={query} onChange={event => { setQuery(event.target.value); restart(); }} onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && results.length) {
          event.preventDefault();
          const next = active < 0 ? event.key === 'ArrowDown' ? 0 : results.length - 1
            : (active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
          setSelectedIndex(next);
          setMoved(true);
          setRefused('');
          document.getElementById(`command-${next}`)?.scrollIntoView({ block: 'nearest' });
        } else if (event.key === 'Enter') {
          event.preventDefault();
          if (!event.repeat) choose(ready);
        }
      }}/></label>
    <div className="action-filters" role="group" aria-label={t('Catégories d’actions')}>
      {[frequent, ...actionCategories.filter(category => items.some(({ group }) => group === category))].map(name => <button type="button" key={name} aria-pressed={filter === name}
        onClick={() => { setFilter(filter === name ? undefined : name as Filter); restart(); }}>{shownName(name)}</button>)}
    </div>
    {results.length ? <ul className="command-list">{shown.map(({ title, actions }) => actions.map((offered, position) => {
      const index = results.indexOf(offered);
      const { item: { icon, checked }, label, unavailable } = offered;
      const reason = `${list}-${index}`;
      return <li key={label}>{!position && <h3>{shownName(title)}</h3>}<button type="button" id={`command-${index}`} className={index === active ? 'is-active' : ''} aria-label={label} aria-pressed={checked}
        aria-disabled={unavailable ? true : undefined} aria-describedby={unavailable ? reason : undefined} onClick={() => choose(offered)}>
        <Icon name={icon} size={16}/><span>{label}{unavailable && <small id={reason}>{unavailable}</small>}</span></button></li>;
    }))}</ul> : <p className="panel-empty" role="status">{t('Aucune action correspondante.')}</p>}
    <p className="sr-only" role="status">{refused || (ready ? `${ready.label}${ready.unavailable ? `. ${ready.unavailable}` : ''}` : '')}</p>
  </Dialog>;
}
