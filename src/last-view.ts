import { useCallback, useEffect, useRef } from 'react';
import type { BoardView } from './model';

/**
 * Dernière vue de chaque tableau, pour reprendre là où l’on était : le centre et le zoom, jamais des pixels.
 * Elle ne quitte pas ce navigateur ; ni le serveur ni les autres personnes ne la connaissent.
 */
export type LastViewPlace = { storage: 'local' | 'session'; key: string };
type KeptView = [x: number, y: number, zoom: number, time: number];

export const lastViewLimit = 100;
const writeDelay = 250;
const farthest = 1e9;

export const accountViews = (accountId: string): LastViewPlace => ({ storage: 'local', key: `canevif:last-views:${accountId}` });
/** Un visiteur n’a pas de compte : ses vues vivent avec son onglet, comme son nom. */
export const visitorViews: LastViewPlace = { storage: 'session', key: 'canevif-visiteur-vues' };

function isKeptView(value: unknown): value is KeptView {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(Number.isFinite)) return false;
  const [x, y, zoom] = value;
  return Math.abs(x) <= farthest && Math.abs(y) <= farthest && zoom >= 0.0001 && zoom <= 4;
}

export function parseLastViews(raw: string | null): Record<string, KeptView> {
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, KeptView] => isKeptView(entry[1])));
  } catch { return {}; }
}

/** Au-delà de la limite, les tableaux quittés depuis le plus longtemps s’oublient. */
export function addLastView(views: Record<string, KeptView>, boardId: string, { x, y, zoom }: BoardView, time: number) {
  const view: KeptView = [x, y, zoom, time];
  if (!isKeptView(view)) return views;
  return Object.fromEntries(Object.entries({ ...views, [boardId]: view }).sort((a, b) => b[1][3] - a[1][3]).slice(0, lastViewLimit));
}

const storageOf = ({ storage }: LastViewPlace) => storage === 'local' ? window.localStorage : window.sessionStorage;
/** Vues effacées par un départ : la page qui se ferme ne doit pas les réécrire. */
const forgotten = new Set<string>();

/** Dernier contenu écrit par cet onglet, pour le reconnaître s’il croise un départ. */
const written = new Map<string, string>();

/**
 * À appeler à chaque ouverture d’un tableau, même si un lien décide de la vue : la place existe alors dans le navigateur,
 * et sa disparition dit plus tard à cet onglet que le compte a été quitté ailleurs, même sans aucune vue à effacer.
 */
export function readLastView(place: LastViewPlace, boardId: string): BoardView | undefined {
  forgotten.delete(place.key);
  try {
    const storage = storageOf(place);
    const raw = storage.getItem(place.key);
    if (raw === null) storage.setItem(place.key, '{}');
    const views = parseLastViews(raw);
    if (!Object.hasOwn(views, boardId)) return;
    const [x, y, zoom] = views[boardId];
    return { x, y, zoom };
  } catch { return; }
}

function saveLastView(place: LastViewPlace, boardId: string, view: BoardView) {
  if (forgotten.has(place.key)) return;
  try {
    const storage = storageOf(place);
    const raw = storage.getItem(place.key);
    if (raw === null) { forgotten.add(place.key); return; }
    const next = JSON.stringify(addLastView(parseLastViews(raw), boardId, view, Date.now()));
    written.set(place.key, next);
    storage.setItem(place.key, next);
  } catch { /* Sans stockage, le tableau s’ouvre sur sa vue de départ. */ }
}

export function forgetLastViews(place: LastViewPlace) {
  forgotten.add(place.key);
  try { storageOf(place).removeItem(place.key); } catch { /* Rien à effacer. */ }
}

/** Le compte a été quitté dans un autre onglet. Une vue écrite ici au même instant, avant d’en être averti, s’efface aussi. */
function leftElsewhere(place: LastViewPlace) {
  forgotten.add(place.key);
  try {
    const storage = storageOf(place), raw = storage.getItem(place.key);
    if (raw !== null && raw === written.get(place.key)) storage.removeItem(place.key);
  } catch { /* Rien à effacer. */ }
}

/**
 * Rend la fonction à appeler à chaque changement de vue. Rien n’est gardé tant que la vue est celle de l’ouverture :
 * qui n’a rien déplacé retrouvera la vue de départ du moment. `command` est la dernière demande de déplacement ;
 * `paused` dit que la vue appartient à une présentation ou à la zone d’un groupe, pas à la personne.
 */
export function useLastView({ storage, key }: LastViewPlace, boardId: string | undefined, paused: boolean, command: { token: number } | undefined) {
  const moved = useRef(false);
  const pending = useRef<BoardView>(undefined);
  const timer = useRef(0);
  const isPaused = useRef(paused);
  isPaused.current = paused;
  const token = command?.token;
  useEffect(() => { if (token) moved.current = true; }, [token]);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = 0;
    const view = pending.current;
    pending.current = undefined;
    if (view && boardId) saveLastView({ storage, key }, boardId, view);
  }, [boardId, key, storage]);

  useEffect(() => {
    const controller = new AbortController();
    const touch = () => { moved.current = true; };
    for (const type of ['pointerdown', 'wheel', 'keydown']) {
      window.addEventListener(type, touch, { capture: true, passive: true, signal: controller.signal });
    }
    window.addEventListener('pagehide', flush, { signal: controller.signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); }, { signal: controller.signal });
    // Une déconnexion dans un autre onglet efface les vues : celui-ci ne doit pas les réécrire.
    window.addEventListener('storage', event => { if (event.key === key && event.newValue === null) leftElsewhere({ storage, key }); }, { signal: controller.signal });
    return () => { controller.abort(); flush(); };
  }, [flush, key, storage]);

  return useCallback((view: BoardView) => {
    if (!moved.current || isPaused.current) return;
    pending.current = { x: view.x, y: view.y, zoom: view.zoom };
    timer.current ||= window.setTimeout(flush, writeDelay);
  }, [flush]);
}
