import { Search } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { locale, plural, t } from '../i18n/text.ts';

export type VisitorMode = 'closed' | 'read' | 'contribute';
export type Settings = { revision: number; visitorMode: VisitorMode; visitorMaxHours: number; visitorsUnderSso: boolean; spaceCreation: 'everyone' | 'administrators' };
export type Installation = {
  settings: Settings;
  visitors: { linksEnabled: boolean; contributionEnabled: boolean; spaces: number; openSpaces: number };
  identity: { enforcedSpaces: number; directoryAccounts: number; directorySuspended: number };
};
export const root = '/api/application';
export const visitorModes: Record<VisitorMode, string> = { closed: t('Fermés'), read: t('Lecture seule'), contribute: t('Lecture et modification') };
export const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
export const enforcedText = (count: number) => plural(count, '{count} espace impose la connexion de l’organisation.', '{count} espaces imposent la connexion de l’organisation.', { count });
/** Ce que seul un lecteur d’écran entend. */
export const more = (text: ReactNode) => <span className="sr-only">{text}</span>;

/** Panneau ouvert depuis une ligne, au-dessus de la liste : il vient à l’écran avec le clavier. `leave` les rend à la ligne quand il se ferme sans rien changer. */
export function usePanel() {
  const title = useRef<HTMLHeadingElement>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    opener.current = document.activeElement;
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView({ block: 'center' });
  }, []);
  return { title, leave: () => { if (opener.current instanceof HTMLElement) opener.current.focus(); } };
}

/** Recherche et page d’une liste : une nouvelle recherche revient au début. */
export function useListPath(section: string) {
  const [text, setText] = useState('');
  const [place, setPlace] = useState({ query: '', page: 0 });
  useEffect(() => {
    if (text.trim() === place.query) return;
    const timer = setTimeout(() => setPlace({ query: text.trim(), page: 0 }), 250);
    return () => clearTimeout(timer);
  }, [text, place.query]);
  return { text, setText, page: place.page, setPage: (page: number) => setPlace(current => ({ ...current, page })),
    path: `${root}/${section}?${new URLSearchParams({ q: place.query, page: String(place.page) })}` };
}

export function ListSearch({ label, value, change, children }: { label: string; value: string; change: (value: string) => void; children?: ReactNode }) {
  return <div className="admin-toolbar">
    <label className="admin-search"><Search size={17} aria-hidden="true"/><input type="search" value={value} maxLength={120} aria-label={label} placeholder={label} onChange={event => change(event.currentTarget.value)}/></label>
    {children}
  </div>;
}

export function Pages({ page, more, go }: { page: number; more: boolean; go: (page: number) => void }) {
  // Une page se lit depuis son début, pas depuis le bouton du bas.
  const turn = (next: number) => { go(next); window.scrollTo({ top: 0 }); };
  return page === 0 && !more ? null : <nav className="button-row" aria-label={t('Pages de la liste')}>
    <button type="button" className="button button-secondary" disabled={page === 0} onClick={() => turn(page - 1)}>{t('Précédents')}</button>
    <button type="button" className="button button-secondary" disabled={!more} onClick={() => turn(page + 1)}>{t('Suivants')}</button>
  </nav>;
}
