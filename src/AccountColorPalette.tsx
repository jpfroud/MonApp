import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { t } from './i18n/text.ts';

export const personalColorLimit = 24;
type Palette = { colors: string[]; revision: number };
type PaletteRequest = (path: string, method: string, body: unknown, signal: AbortSignal,
  headers: Record<string, string>) => Promise<unknown>;
type Transport = {
  read: (signal: AbortSignal) => Promise<unknown>;
  write: (palette: Palette, signal: AbortSignal) => Promise<unknown>;
};
const AccountPaletteContext = createContext<Transport | null>(null);

export function AccountColorPaletteProvider({ accountId, request, active = true, children }: {
  accountId: string;
  request: PaletteRequest;
  active?: boolean;
  children: ReactNode;
}) {
  const transport = useMemo<Transport>(() => {
    const path = '/account/color-palette';
    const headers = { 'X-Canevif-Account': accountId, 'Cache-Control': 'no-cache' };
    return {
      read: signal => request(path, 'GET', undefined, AbortSignal.any([signal, AbortSignal.timeout(6000)]), headers),
      write: (palette, signal) => request(path, 'PUT', palette, AbortSignal.any([signal, AbortSignal.timeout(6000)]), headers),
    };
  }, [accountId, request]);
  return <AccountPaletteContext value={active ? transport : null}>{children}</AccountPaletteContext>;
}

function parsePalette(value: unknown): Palette {
  if (!value || typeof value !== 'object' || !('colors' in value) || !('revision' in value)
    || !Array.isArray(value.colors) || value.colors.length > personalColorLimit
    || !value.colors.every(color => typeof color === 'string' && /^#[\da-f]{6}$/.test(color))
    || new Set(value.colors).size !== value.colors.length
    || typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision < 0
    || value.revision === 0 && value.colors.length !== 0) {
    throw new Error(t('Palette personnelle illisible.'));
  }
  return { colors: value.colors, revision: value.revision };
}

type OpenPalette = { controller: AbortController; palette?: Palette; busy: boolean };

// Every opening is a separate read. The account revision, rather than a local cache,
// protects a palette opened in another tab or through a second selector.
export function useAccountColorPalette(open: boolean) {
  const transport = useContext(AccountPaletteContext);
  const lease = useRef<OpenPalette | undefined>(undefined);
  const [palette, setPalette] = useState<Palette>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useLayoutEffect(() => {
    setPalette(undefined);
    setBusy(false);
    setMessage('');
    if (!open || !transport) return;
    const scope: OpenPalette = { controller: new AbortController(), busy: false };
    lease.current = scope;
    void transport.read(scope.controller.signal).then(result => {
      if (lease.current !== scope) return;
      scope.palette = parsePalette(result);
      setPalette(scope.palette);
    }).catch(() => {
      // Older versions and temporary network errors leave the ordinary picker usable.
    });
    return () => {
      lease.current = undefined;
      scope.controller.abort();
    };
  }, [open, transport]);

  async function save(colors: string[]) {
    const scope = lease.current;
    if (!transport || !scope || !palette || scope.palette !== palette || scope.busy || scope.controller.signal.aborted) return false;
    scope.busy = true;
    setBusy(true);
    setMessage('');
    const active = () => lease.current === scope && !scope.controller.signal.aborted;
    try {
      const current = parsePalette(await transport.write({ colors, revision: palette.revision }, scope.controller.signal));
      if (!active()) return false;
      if (current.revision !== palette.revision + 1 || current.colors.length !== colors.length
        || current.colors.some((color, index) => color !== colors[index])) throw new Error(t('Reçu de palette illisible.'));
      scope.palette = current;
      setPalette(current);
      return true;
    } catch (error) {
      if (!active()) return false;
      const conflict = typeof error === 'object' && error !== null && 'status' in error && error.status === 409;
      // The write may have reached the server. Read the confirmed value and never replay a stale replacement.
      setMessage(conflict ? t('Vos couleurs ont changé dans une autre session. Réessayez.')
        : t('La modification de vos couleurs n’a pas pu être confirmée.'));
      scope.palette = undefined;
      setPalette(undefined);
      try {
        const current = parsePalette(await transport.read(scope.controller.signal));
        if (active()) {
          scope.palette = current;
          setPalette(current);
        }
      } catch { /* Leave the custom picker usable. */ }
      return false;
    } finally {
      if (active()) {
        scope.busy = false;
        setBusy(false);
      }
    }
  }

  return { available: transport !== null, palette: open && transport ? palette : undefined, busy, message, save };
}
