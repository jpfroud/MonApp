import { Search } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

export type VisitorMode = 'closed' | 'read' | 'contribute';
export type Settings = { revision: number; visitorMode: VisitorMode; visitorMaxHours: number; visitorsUnderSso: boolean; spaceCreation: 'everyone' | 'administrators' };
export type Installation = {
  settings: Settings;
  visitors: { linksEnabled: boolean; contributionEnabled: boolean; spaces: number; openSpaces: number };
  identity: { enforcedSpaces: number; directoryAccounts: number; directorySuspended: number };
};
export const root = '/api/application';
export const visitorModes: Record<VisitorMode, string> = { closed: 'Fermés', read: 'Lecture seule', contribute: 'Lecture et modification' };
export const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
export const count = (total: number, one: string, many = `${one}s`) => `${total} ${total > 1 ? many : one}`;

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
  return page === 0 && !more ? null : <nav className="button-row" aria-label="Pages de la liste">
    <button type="button" className="button button-secondary" disabled={page === 0} onClick={() => go(page - 1)}>Précédents</button>
    <button type="button" className="button button-secondary" disabled={!more} onClick={() => go(page + 1)}>Suivants</button>
  </nav>;
}
