import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';

/** Page de l’accueil gardée dans l’historique du navigateur : « Précédent » y revient, à la hauteur quittée. Rien n’est écrit dans l’adresse. */
type Entry = { id: string; accountId: string; place: unknown };
const field = 'canevifHome', topField = 'canevifHomeTop';
const state = (): Record<string, unknown> => window.history.state && typeof window.history.state === 'object' ? window.history.state as Record<string, unknown> : {};
const entry = () => state()[field] as Entry | undefined;
const nextId = () => Math.random().toString(36).slice(2);
const text = (place: object) => JSON.stringify(Object.entries(place).filter(([, value]) => value !== undefined).sort(([a], [b]) => a < b ? -1 : 1));

export const samePlace = (a: object | null, b: object) => a !== null && text(a) === text(b);

/** Les textes cherchés restent en mémoire, jamais dans l’historique que le navigateur garde : rechargée, une recherche rend l’accueil. */
const searches = new Map<string, string>();
export const forgetHomeSearches = () => searches.clear();

/** La page de cette étape de l’historique, si elle appartient à ce compte. */
export function keptPlace<P extends object>(accountId: string): P | null {
  const kept = entry();
  if (kept?.accountId !== accountId || !kept.place || typeof kept.place !== 'object') return null;
  const place = kept.place as P & { view?: string };
  if (place.view !== 'search') return place;
  const query = searches.get(kept.id);
  return query === undefined ? { ...place, view: 'home' } : { ...place, query };
}

/** Une page qui n’existe plus est remplacée dans l’historique, pas gardée derrière la suivante. */
export function forgetKeptPlace() {
  const { [field]: _place, [topField]: _top, ...others } = state();
  window.history.replaceState(others, '');
}

/** Inscrit la page ouverte. Une étape sans page, à la même adresse, la reçoit ; sinon la page s’ajoute à l’historique. */
export function keepPlace(accountId: string, place: object, url: string, first: boolean) {
  const kept = keptPlace<object>(accountId);
  const sameAddress = url === window.location.href;
  if (sameAddress && samePlace(kept, place)) return;
  const id = nextId();
  const { query, ...shown } = place as { query?: string };
  if (query !== undefined) searches.set(id, query);
  const next = { [field]: { id, accountId, place: shown } satisfies Entry };
  if (first || (!kept && sameAddress)) {
    const { [topField]: _top, ...others } = state();
    window.history.replaceState({ ...others, ...next }, '', url);
  } else window.history.pushState(next, '', url);
}

/** Hauteur de chaque page quittée depuis l’ouverture de l’onglet. */
const tops = new Map<string, number>();
/** Hauteur de l’accueil au moment d’ouvrir un tableau : le bouton de retour ouvre une nouvelle étape, au même endroit. */
let lastTop: { accountId: string; place: string; top: number } | undefined;

const interactions = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** Garde la hauteur de la page et la rend au retour, dès que la liste est assez longue. */
export function useKeptScroll(accountId: string, place: object) {
  const shown = useRef({ accountId, place });
  shown.current = { accountId, place };
  const wanted = useRef(0);
  const leaving = useRef(false);
  const restore = useCallback(() => {
    if (!wanted.current) return;
    window.scrollTo({ top: wanted.current });
    if (Math.abs(window.scrollY - wanted.current) <= 1) wanted.current = 0;
  }, []);
  const remember = useCallback(() => {
    const kept = entry();
    if (leaving.current || wanted.current || !kept) return;
    tops.set(kept.id, window.scrollY);
    lastTop = { accountId: shown.current.accountId, place: text(shown.current.place), top: window.scrollY };
  }, []);
  /** Avant de changer de page : la hauteur de celle qu’on quitte ne bouge plus. */
  const leave = useCallback(() => { wanted.current = 0; leaving.current = true; }, []);
  /** Une fois la page affichée. `back` : on y revient, elle reprend sa hauteur. */
  const arrive = useCallback((back: boolean) => {
    leaving.current = false;
    const kept = entry();
    const left = kept && tops.get(kept.id);
    wanted.current = back ? left ?? (Number(state()[topField]) || 0) : 0;
    restore();
  }, [restore]);
  useLayoutEffect(() => {
    const restoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    const same = lastTop?.accountId === accountId && lastTop.place === text(shown.current.place) ? lastTop.top : 0;
    const kept = entry();
    wanted.current = (kept && tops.get(kept.id)) ?? (Number(state()[topField]) || same);
    restore();
    const grown = new ResizeObserver(restore);
    grown.observe(document.body);
    const settle = () => { wanted.current = 0; };
    const closing = () => { if (entry()) window.history.replaceState({ ...state(), [topField]: window.scrollY }, ''); };
    window.addEventListener('scroll', remember, { passive: true });
    window.addEventListener('pagehide', closing);
    for (const name of interactions) window.addEventListener(name, settle, { passive: true });
    return () => {
      grown.disconnect();
      window.history.scrollRestoration = restoration;
      window.removeEventListener('scroll', remember);
      window.removeEventListener('pagehide', closing);
      for (const name of interactions) window.removeEventListener(name, settle);
    };
    // Une seule fois : les changements de page passent par `leave` et `arrive`.
  }, []);
  return useMemo(() => ({ leave, arrive }), [leave, arrive]);
}
