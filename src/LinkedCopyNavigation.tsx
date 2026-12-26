import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { SyncedCopySource } from './model';
import { syncedCopyLeaseDuration } from './synced-copy-lease';
import { t } from './i18n/text.ts';

type Location = SyncedCopySource & { boardName: string };
type Navigation = { original: Location; copies: Location[]; nextCursor: string | null };
type Lease = Navigation & { expiresAt: number; wallExpiresAt: number };
type Props = {
  boardId: string;
  objectId: string;
  accountId: string;
  openLocation: (location: SyncedCopySource) => void;
};

const leaseTime = 15_000;
const identifier = /^[a-z0-9][a-z0-9_.:-]{0,127}$/iu;
const locationKey = ({ boardId, objectId }: SyncedCopySource) => `${boardId}/${objectId}`;

function readLocation(value: Location) {
  if (!value || typeof value.boardId !== 'string' || typeof value.objectId !== 'string'
    || !identifier.test(value.boardId) || !identifier.test(value.objectId)
    || typeof value.boardName !== 'string' || !value.boardName.trim() || value.boardName.length > 120) {
    throw new Error(t('Le tableau de cette copie est indisponible.'));
  }
  const { boardId, objectId, boardName } = value;
  return { boardId, objectId, boardName };
}

function readPage(value: Navigation) {
  if (!value || !Array.isArray(value.copies) || value.copies.length > 50
    || (value.nextCursor !== null && (typeof value.nextCursor !== 'string' || !value.nextCursor.length || value.nextCursor.length > 512))) {
    throw new Error(t('La liste des copies liées est indisponible.'));
  }
  return { original: readLocation(value.original), copies: value.copies.map(readLocation), nextCursor: value.nextCursor };
}

function available() { return navigator.onLine && document.visibilityState === 'visible'; }
function fresh(lease: Lease | undefined): lease is Lease {
  return !!lease && performance.now() < lease.expiresAt && Date.now() < lease.wallExpiresAt;
}

export default function LinkedCopyNavigation({ boardId, objectId, accountId, openLocation }: Props) {
  const [lease, setLease] = useState<Lease>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string }>();
  const latest = useRef<Lease | undefined>(undefined);
  const active = useRef<AbortController | undefined>(undefined);
  const expires = useRef<number | undefined>(undefined);

  const clear = useCallback((feedback?: { error: boolean; message: string }) => {
    active.current?.abort();
    active.current = undefined;
    window.clearTimeout(expires.current);
    latest.current = undefined;
    setLease(undefined);
    setBusy(false);
    setFeedback(feedback);
  }, []);

  const load = useCallback(async (cursor?: string) => {
    if (active.current || !available()) return;
    const previous = latest.current;
    if (cursor && (!fresh(previous) || previous.nextCursor !== cursor)) {
      clear({ error: false, message: t('Actualisez la liste pour continuer.') });
      return;
    }
    if (!cursor) clear();
    const controller = new AbortController();
    active.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    const started = performance.now();
    const wallStarted = Date.now();
    const query = cursor ? `?${new URLSearchParams({ cursor })}` : '';
    setBusy(true);
    setFeedback(undefined);
    try {
      const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/synced-copies/${encodeURIComponent(objectId)}${query}`, {
        cache: 'no-store', credentials: 'same-origin', headers: { 'X-Canevif-Account': accountId }, signal,
      });
      signal.throwIfAborted();
      if (!available() || active.current !== controller) return;
      if ([401, 403, 404].includes(response.status)) {
        clear({ error: true, message: t('Les emplacements de cette copie ne sont plus accessibles.') });
        await response.body?.cancel().catch(() => {});
        return;
      }
      if (!response.ok) throw new Error(t('La liste des copies liées est momentanément indisponible.'));
      const budget = syncedCopyLeaseDuration(response.headers, leaseTime);
      const expiry = Math.min(cursor && previous ? previous.expiresAt : Infinity, started + budget);
      const wallExpiry = Math.min(cursor && previous ? previous.wallExpiresAt : Infinity, wallStarted + budget);
      const { navigation } = await response.json() as { navigation: Navigation };
      signal.throwIfAborted();
      if (!available() || active.current !== controller) return;
      const page = readPage(navigation);
      if (cursor && (!previous || locationKey(page.original) !== locationKey(previous.original) || page.nextCursor === cursor)) {
        clear({ error: true, message: t('Les copies liées ont changé. Actualisez la liste.') });
        return;
      }
      const copies = new Map<string, Location>();
      for (const location of [...(cursor ? previous?.copies ?? [] : []), ...page.copies]) {
        if (locationKey(location) !== locationKey(page.original)) copies.set(locationKey(location), location);
      }
      const next = { original: page.original, copies: [...copies.values()], nextCursor: page.nextCursor, expiresAt: expiry, wallExpiresAt: wallExpiry };
      if (!fresh(next)) {
        clear({ error: false, message: t('La liste a expiré. Actualisez-la pour continuer.') });
        return;
      }
      latest.current = next;
      setLease(next);
      window.clearTimeout(expires.current);
      expires.current = window.setTimeout(() => clear({ error: false, message: t('La liste a expiré. Actualisez-la pour continuer.') }),
        Math.max(1, Math.ceil(expiry - performance.now())));
    } catch (failure) {
      if (controller.signal.aborted) return;
      const timedOut = signal.aborted || (failure instanceof Error && failure.name === 'TimeoutError');
      setFeedback({ error: true, message: timedOut ? t('La liste n’a pas répondu à temps. Actualisez-la pour réessayer.')
        : failure instanceof Error && !(failure instanceof TypeError) ? failure.message : t('La liste des copies liées est momentanément indisponible.') });
    } finally {
      if (active.current === controller) {
        active.current = undefined;
        setBusy(false);
      }
    }
  }, [accountId, boardId, objectId, clear]);

  useLayoutEffect(() => {
    const onUnavailable = () => clear({ error: false, message: t('Actualisez la liste pour continuer.') });
    const onVisibility = () => { if (!available()) onUnavailable(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('offline', onUnavailable);
    window.addEventListener('pagehide', onUnavailable);
    void load();
    return () => {
      active.current?.abort();
      active.current = undefined;
      window.clearTimeout(expires.current);
      latest.current = undefined;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('offline', onUnavailable);
      window.removeEventListener('pagehide', onUnavailable);
    };
  }, [clear, load]);

  function go(location: Location) {
    const current = latest.current;
    if (!available() || !fresh(current)) {
      clear({ error: false, message: t('Actualisez la liste pour ouvrir cet emplacement.') });
      return;
    }
    const key = locationKey(location);
    if (locationKey(current.original) === key || current.copies.some(copy => locationKey(copy) === key)) openLocation(location);
  }

  const current = available() && fresh(lease) ? lease : undefined;
  const anchor = locationKey({ boardId, objectId });
  const renderLocation = (location: Location, position?: number) => locationKey(location) === anchor
    ? <span aria-current="location">{t('{name} · Objet sélectionné', { name: location.boardName })}</span>
    : <button type="button" className="button button-secondary" onClick={() => go(location)}>
      {location.boardName}{position !== undefined && t(' · copie {position}', { position })}</button>;
  const perBoard = new Map<string, number>();
  for (const copy of current?.copies ?? []) perBoard.set(copy.boardId, (perBoard.get(copy.boardId) ?? 0) + 1);
  const positionByBoard = new Map<string, number>();

  return <div className="stack-form" aria-busy={busy}>
    {busy && <p className="field-hint" role="status">{t('Chargement des copies liées…')}</p>}
    {feedback && <p className={feedback.error ? 'form-error' : 'field-hint'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    {current && <>
      <section aria-label={t('Original')}><h3>{t('Original')}</h3>{renderLocation(current.original)}</section>
      <section aria-label={t('Copies')}><h3>{t('Copies')}</h3>
        {current.copies.length === 0 ? <p className="field-hint">{t('Aucune copie liée accessible.')}</p>
          : <ul className="stack-form">{current.copies.map(copy => {
            const position = (positionByBoard.get(copy.boardId) ?? 0) + 1;
            positionByBoard.set(copy.boardId, position);
            return <li key={locationKey(copy)}>{renderLocation(copy, (perBoard.get(copy.boardId) ?? 0) > 1 ? position : undefined)}</li>;
          })}</ul>}
      </section>
    </>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={busy} onClick={() => void load()}>{t('Actualiser les copies')}</button>
      {current?.nextCursor && <button type="button" className="button button-secondary" disabled={busy}
        onClick={() => void load(current.nextCursor ?? undefined)}>{t('Afficher d’autres copies')}</button>}
    </div>
  </div>;
}
