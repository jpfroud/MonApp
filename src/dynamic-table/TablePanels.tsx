import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { TableRows } from '../table';
import { checkedCell, columnOptions, groupable, optionRows, viewGroup, type OptionChange, type ViewChange } from './dynamic-table';
import { filterTests, optionNameLimit, type DynamicStyle, type TableView, type ViewFilter } from './dynamic-table-style';
import { plural, t, tc } from '../i18n/text.ts';

/** Fonds clairs : le texte du tableau reste lisible dessus. */
const colors: [string, string][] = [['', t('Sans couleur')], ['#d9dbe6', t('Gris')], ['#f7c9c9', t('Rouge')], ['#fbdcb8', t('Orange')], ['#fbeeb0', t('Jaune')], ['#cdebc9', t('Vert')], ['#c4e6ee', t('Turquoise')], ['#cbdcfb', t('Bleu')], ['#e0d0f7', t('Violet')], ['#f8cfe4', t('Rose')]];

function Panel({ label, close, children }: { label: string; close: () => void; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null), latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.querySelector<HTMLElement>('input, select, button')?.focus({ preventScroll: true });
    const press = (event: PointerEvent) => {
      if (root.current?.contains(event.target as Node)) return;
      // Le champ ouvert s’enregistre en perdant le clavier : fermé d’abord, le volet emporterait ce qui vient d’être tapé.
      if (document.activeElement instanceof HTMLElement && root.current?.contains(document.activeElement)) document.activeElement.blur();
      latest.current();
    };
    document.addEventListener('pointerdown', press, true);
    return () => { document.removeEventListener('pointerdown', press, true); if (before?.isConnected && (!document.activeElement || document.activeElement === document.body)) before.focus({ preventScroll: true }); };
  }, []);
  // Un bouton qui disparaît avec sa ligne laisse le clavier dans le volet.
  useEffect(() => { if (!document.activeElement || document.activeElement === document.body) root.current?.focus({ preventScroll: true }); });
  return <div className="table-panel" role="dialog" tabIndex={-1} aria-label={label} ref={root} onPointerDown={event => event.stopPropagation()}
    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); close(); } }}>
    <header><strong>{label}</strong><button type="button" aria-label={t('Fermer')} onClick={close}><X aria-hidden="true"/></button></header>{children}</div>;
}

/** Choix d’une colonne : ajouter, renommer, colorer, ranger, supprimer. */
export function ColumnOptions({ rows, dynamic, column, change, close }: { rows: TableRows; dynamic: DynamicStyle; column: number; change: (change: OptionChange) => void; close: () => void }) {
  const [added, setAdded] = useState(''), [asked, setAsked] = useState<string | null>(null);
  const setting = dynamic.columns[column], options = columnOptions(rows, column, setting);
  const uses = (name: string) => optionRows(rows, column, name, setting?.kind === 'multi');
  return <Panel label={t('Choix de {label}', { label: rows[0][column].trim() || String(column + 1) })} close={close}>
    <ul>{options.map(({ name, color }, index) => <li key={name}>
      <select aria-label={t('Couleur de {name}', { name })} value={color} style={{ background: color || undefined }} onChange={event => change({ do: 'color', name, color: event.currentTarget.value })}>
        {colors.map(([value, label]) => <option key={value} value={value}>{label}</option>)}{!colors.some(([value]) => value === color) && <option value={color}>{color}</option>}</select>
      <input aria-label={t('Nom du choix {name}', { name })} defaultValue={name} maxLength={optionNameLimit} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur(); }}
        onBlur={event => { const to = event.currentTarget.value.trim(); if (to && to !== name) change({ do: 'rename', name, to }); event.currentTarget.value = name; }}/>
      <button type="button" aria-label={t('Monter {name}', { name })} disabled={!index} onClick={() => change({ do: 'move', name, step: -1 })}><ArrowUp aria-hidden="true"/></button>
      <button type="button" aria-label={t('Descendre {name}', { name })} disabled={index === options.length - 1} onClick={() => change({ do: 'move', name, step: 1 })}><ArrowDown aria-hidden="true"/></button>
      <button type="button" aria-label={t('Supprimer {name}', { name })} onClick={() => { if (uses(name).length) setAsked(name); else { setAsked(null); change({ do: 'remove', name }); } }}><Trash2 aria-hidden="true"/></button>
      {asked === name && uses(name).length > 0 && <small role="alert">{plural(uses(name).length, 'Encore utilisé à la ligne {rows}. Changez d’abord cette cellule.', 'Encore utilisé aux lignes {rows}. Changez d’abord ces cellules.', { rows: uses(name).join(', ') })}</small>}
    </li>)}</ul>
    <form onSubmit={event => { event.preventDefault(); if (added.trim()) { change({ do: 'add', name: added }); setAdded(''); } }}>
      <input aria-label={t('Nouveau choix')} placeholder={t('Nouveau choix')} value={added} maxLength={optionNameLimit} onChange={event => setAdded(event.currentTarget.value)}/>
      <button type="submit" disabled={!added.trim()}><Plus aria-hidden="true"/>{t('Ajouter')}</button></form>
  </Panel>;
}

/** Quelqu’un a pu retirer un filtre avant celui-ci : le geste ne touche que celui qu’on voyait. */
const sameFilter = (one: ViewFilter, other: ViewFilter) => one.column === other.column && one.test === other.test && one.value === other.value;
const settingsOf = ({ group, sort, filters, hidden }: TableView) => JSON.stringify([group ?? null, sort ? [sort.column, sort.direction] : null, filters.map(({ column, test, value }) => [column, test, value]), hidden]);
const filterMoved = t('Ce filtre vient de changer. Réessayez.');
const testLabels: Record<ViewFilter['test'], string> = { is: t('est'), not: t('n’est pas'), has: t('contient'), empty: t('est vide'), filled: t('est rempli'), above: t('au moins'), below: t('au plus') };

/** Regroupement, tri, filtres et colonnes masquées d’une vue ajoutée. */
export function ViewSettings({ name, rows, dynamic, view: saved, change: send, close }: { name: string; rows: TableRows; dynamic: DynamicStyle; view: TableView; change: (next: ViewChange) => void | Promise<void>; close: () => void }) {
  // Un réglage paraît tout de suite, et le suivant part de lui. Le volet ne revient à la vue enregistrée qu’une fois qu’elle l’a rejoint :
  // plus tôt, un second geste partirait d’un état dépassé. Refusé, un réglage s’efface après quelques secondes.
  const [local, setLocal] = useState<TableView | null>(null), latest = useRef(saved), view = local ?? saved;
  const joined = local !== null && settingsOf(local) === settingsOf(saved);
  useLayoutEffect(() => { if (joined) setLocal(null); }, [joined]);
  useEffect(() => { if (!local) return; const timer = window.setTimeout(() => setLocal(null), 4000); return () => window.clearTimeout(timer); }, [local]);
  latest.current = view;
  const change = (next: ViewChange) => {
    const patch = next(latest.current);
    if (typeof patch !== 'string') setLocal(latest.current = { ...latest.current, ...patch });
    void send(next);
  };
  const heads = rows[0].map((head, column) => ({ column, label: head.trim() || t('colonne {number}', { number: column + 1 }), kind: dynamic.columns[column]?.kind ?? 'text' }));
  const lanes = view.type === 'lanes', { filters, hidden, sort } = view;
  const setFilter = (index: number, patch: Partial<ViewFilter>) => change(({ filters: now }) => now[index] && sameFilter(now[index], filters[index]) ? { filters: now.map((filter, at) => at === index ? { ...filter, ...patch } : filter) } : filterMoved);
  return <Panel label={t('Réglages de la vue {name}', { name })} close={close}>
    <label>{t('Regrouper par')}<select value={viewGroup(dynamic, view, rows[0].length) ?? ''} onChange={event => { const group = event.currentTarget.value === '' ? undefined : Number(event.currentTarget.value); change(() => ({ group })); }}>
      {!lanes && <option value="">{t('Aucun regroupement')}</option>}{heads.filter(({ kind }) => !lanes || groupable(kind)).map(({ column, label }) => <option key={column} value={column}>{label}</option>)}</select></label>
    <label>{t('Trier par')}<select value={sort?.column ?? ''} onChange={event => { const { value } = event.currentTarget; change(({ sort: now }) => ({ sort: value === '' ? undefined : { column: Number(value), direction: now?.direction ?? 1 } })); }}>
      <option value="">{t('Ordre du tableau')}</option>{heads.map(({ column, label }) => <option key={column} value={column}>{label}</option>)}</select></label>
    {sort && <label>{t('Sens du tri')}<select value={sort.direction} onChange={event => { const direction = event.currentTarget.value === '-1' ? -1 : 1; change(({ sort: now }) => ({ sort: now && { ...now, direction } })); }}><option value="1">{t('Croissant')}</option><option value="-1">{t('Décroissant')}</option></select></label>}
    <fieldset><legend>{t('Filtres')}</legend>
      {filters.map(({ column, test, value }, index) => {
        const kind = dynamic.columns[column]?.kind, values = kind === 'choice' || kind === 'multi' ? columnOptions(rows, column, dynamic.columns[column]) : undefined;
        const label = t('Valeur du filtre {number}', { number: index + 1 }), field = { 'aria-label': label };
        return <div key={index} role="group" aria-label={t('Filtre {number}', { number: index + 1 })}>
          <select aria-label={t('Colonne du filtre {number}', { number: index + 1 })} value={column} onChange={event => setFilter(index, { column: Number(event.currentTarget.value), value: '' })}>{heads.map(head => <option key={head.column} value={head.column}>{head.label}</option>)}</select>
          <select aria-label={t('Condition du filtre {number}', { number: index + 1 })} value={test} onChange={event => setFilter(index, { test: event.currentTarget.value as ViewFilter['test'] })}>
            {filterTests.filter(one => one === test || (one !== 'above' && one !== 'below' || kind === 'number' || kind === 'date')).map(one => <option key={one} value={one}>{testLabels[one]}</option>)}</select>
          {test !== 'empty' && test !== 'filled' && (values && test !== 'has' ? <select {...field} value={value} onChange={event => setFilter(index, { value: event.currentTarget.value })}><option value=""/>{values.map(({ name: one }) => <option key={one}>{one}</option>)}</select>
            : kind === 'check' ? <select {...field} value={value} onChange={event => setFilter(index, { value: event.currentTarget.value })}><option value=""/><option value={checkedCell}>{t('Coché')}</option></select>
            : <input {...field} type={kind === 'date' && test !== 'has' ? 'date' : 'text'} key={`${column}:${value}`} defaultValue={value} maxLength={200} onBlur={event => { if (event.currentTarget.value !== value) setFilter(index, { value: event.currentTarget.value }); }}
              onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur(); }}/>)}
          <button type="button" aria-label={t('Retirer le filtre {number}', { number: index + 1 })} onClick={() => change(({ filters: now }) => now[index] && sameFilter(now[index], filters[index]) ? { filters: now.filter((_, at) => at !== index) } : filterMoved)}><Trash2 aria-hidden="true"/></button></div>;
      })}
      {filters.length < 10 && <button type="button" onClick={() => change(({ filters: now }) => ({ filters: [...now, { column: heads[0].column, test: 'has', value: '' }] }))}><Plus aria-hidden="true"/>{t('Ajouter un filtre')}</button>}
    </fieldset>
    <fieldset><legend>{t('Colonnes montrées')}</legend>{heads.map(({ column, label }) => {
      const shown = !hidden.includes(column);
      return <label key={column}><input type="checkbox" checked={shown} disabled={shown && heads.length - hidden.length < 2} onChange={() => change(({ hidden: now }) => ({ hidden: shown ? [...now.filter(rank => rank !== column), column] : now.filter(rank => rank !== column) }))}/>{label}</label>;
    })}</fieldset>
    <small>{tc('réglages d’une vue', 'Ces réglages valent pour tout le monde, dans cette vue seulement.')}</small>
  </Panel>;
}
