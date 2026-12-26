import { createContext, type MouseEvent } from 'react';
import { canevifLink } from './link-card.ts';
import { siteOf } from './web-address.ts';

/** Appelé au clic sur un lien d’objet : retient le navigateur quand un avertissement ou une ouverture sur place prend le relais. */
export const OpenLinkContext = createContext<((href: string, event: MouseEvent<HTMLElement>) => void) | undefined>(undefined);

export type LinkWarning = { href: string; site: string; canevif: boolean };

const storageKey = (userId: string) => `canevif-sites-ouverts:${userId}`;

function visitedSites(userId: string): string[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(storageKey(userId)) ?? '[]');
    return Array.isArray(saved) ? saved.filter(site => typeof site === 'string') : [];
  } catch { return []; }
}

/** Mémoire de l’onglet, par personne : rien ne reste sur un ordinateur partagé une fois l’onglet fermé. */
export function rememberSite(userId: string, href: string) {
  try {
    sessionStorage.setItem(storageKey(userId), JSON.stringify([...new Set([...visitedSites(userId), new URL(href).origin])].slice(-200)));
  } catch { /* Sans mémoire de l’onglet, l’avertissement revient. */ }
}

/** Ce que demande l’ouverture d’un lien. Un lien Canevif qui n’est pas un simple tableau avertit toujours : ouvrir une invitation la consomme. */
export function linkOpening(href: string, userId: string): { kind: 'here' } | { kind: 'window' } | { kind: 'warn'; warning: LinkWarning } {
  const internal = canevifLink(href, window.location.origin);
  if (internal?.kind === 'board') return { kind: 'here' };
  if (!internal && visitedSites(userId).includes(new URL(href).origin)) return { kind: 'window' };
  return { kind: 'warn', warning: { href, site: siteOf(href), canevif: Boolean(internal) } };
}

export function openHere(href: string) {
  window.history.pushState(null, '', href);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function openWindow(href: string) {
  window.open(href, '_blank', 'noopener,noreferrer');
}
