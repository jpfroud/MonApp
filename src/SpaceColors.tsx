import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

type SpaceColors = { colors: string[]; refresh?: (signal: AbortSignal) => void; join: () => void };
const none: string[] = [];
const SpaceColorsContext = createContext<SpaceColors | null>(null);
const isColor = (color: unknown): color is string => typeof color === 'string' && /^#[\da-f]{6}$/.test(color);

/** Les couleurs de l’espace du tableau. `active` : le serveur en propose pour ce tableau. Un visiteur n’en reçoit pas. */
export function SpaceColorsProvider({ boardId, accountId, active, request, children }: {
  boardId: string;
  accountId: string;
  active: boolean;
  request: (path: string, method: string, body: unknown, signal: AbortSignal, headers: Record<string, string>) => Promise<unknown>;
  children: ReactNode;
}) {
  const [colors, setColors] = useState(none);
  // Le tableau, personnel à l’ouverture, vient d’être déplacé dans un espace.
  const [joined, setJoined] = useState(false);
  const latest = useRef(0);
  const refresh = useMemo(() => (signal: AbortSignal) => {
    const turn = ++latest.current;
    void request(`/boards/${encodeURIComponent(boardId)}/space-colors`, 'GET', undefined, AbortSignal.any([signal, AbortSignal.timeout(6_000)]),
      { 'X-Canevif-Account': accountId, 'Cache-Control': 'no-cache' }).then(answer => {
      const read = (answer as { colors?: unknown }).colors;
      if (turn === latest.current && Array.isArray(read) && read.every(isColor)) setColors(read);
    }).catch((error: unknown) => {
      if (turn !== latest.current || signal.aborted) return;
      // Une panne garde la dernière lecture ; un droit retiré la vide.
      const status = typeof error === 'object' && error && 'status' in error ? Number(error.status) : 0;
      if ([401, 403, 404].includes(status)) setColors(none);
      if (status === 404) setJoined(false);
    });
  }, [boardId, accountId, request]);
  const value = useMemo(() => ({ colors, refresh: active || joined ? refresh : undefined, join: () => setJoined(true) }), [active, joined, colors, refresh]);
  return <SpaceColorsContext value={value}>{children}</SpaceColorsContext>;
}

/** À appeler quand le tableau ouvert entre dans un espace. */
export const useJoinSpaceColors = () => useContext(SpaceColorsContext)?.join;

/** Relues à chaque ouverture d’un sélecteur ; la dernière lecture s’affiche en attendant. */
export function useSpaceColors(open = true) {
  const space = useContext(SpaceColorsContext);
  const refresh = space?.refresh;
  useEffect(() => {
    if (!open || !refresh) return;
    const controller = new AbortController();
    refresh(controller.signal);
    return () => controller.abort();
  }, [open, refresh]);
  return refresh ? space.colors : none;
}

/** Les mêmes, proposées par le sélecteur du navigateur aux champs dont `list` porte cet identifiant. */
export function SpaceColorList({ id }: { id: string }) {
  const colors = useSpaceColors();
  return colors.length > 0 && <datalist id={id}>{colors.map(color => <option key={color} value={color}/>)}</datalist>;
}
