import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { reach } from '../error-text';
import { getApiError } from '../model';
import { administers, type Organization, type Room, type RoomRecord } from './home-data';
import { locale, t } from '../i18n/text.ts';

export const organizationsPath = '/api/organizations';

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}

export async function request<T>(path: string, signal: AbortSignal, method = 'GET', body?: unknown, headers?: Record<string, string>, patience = 8_000): Promise<T> {
  const response = await reach(path, {
    method, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(patience)]),
    headers: { ...headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok || (response.status !== 204 && !data)) {
    const code = data !== null && typeof data === 'object' && 'code' in data && typeof data.code === 'string' ? data.code : undefined;
    throw new ApiError(response.status, response.status < 500 && !response.ok
      ? getApiError(data, t('Cette action est indisponible.')) : t('Le service est indisponible pour le moment.'), code);
  }
  return data as T;
}

/** Relit une donnée au retour de la connexion ou de la fenêtre. */
export function useRevalidation(refresh: () => void) {
  useEffect(() => {
    function onVisible() { if (!document.hidden) refresh(); }
    window.addEventListener('online', refresh);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);
}

export function useCollection<T>(path: string | null, key: string, accountId: string, revision = 0) {
  const reading = useRef<AbortController | null>(null);
  const [state, setState] = useState<{ path: string; accountId: string; items: T[] | null; answer?: Record<string, unknown[]>; error: string; denied: boolean; code?: string } | null>(null);
  const refresh = useCallback(() => {
    if (!path) return;
    reading.current?.abort();
    const read = new AbortController();
    reading.current = read;
    void request<Record<string, T[]>>(path, read.signal, 'GET', undefined, { 'X-Canevif-Account': accountId }).then(data => {
      if (!Array.isArray(data[key])) throw new Error(t('La liste est indisponible.'));
      if (!read.signal.aborted) setState({ path, accountId, items: data[key], answer: data as Record<string, unknown[]>, error: '', denied: false });
    }).catch((error: unknown) => {
      if (read.signal.aborted) return;
      const denied = error instanceof ApiError && [401, 403, 404].includes(error.status);
      // Un accès retiré vide la liste ; une panne garde la dernière connue, et les saisies ouvertes à côté.
      setState(previous => ({ path, accountId, denied,
        items: !denied && previous?.path === path && previous.accountId === accountId ? previous.items : null,
        answer: !denied && previous?.path === path && previous.accountId === accountId ? previous.answer : undefined,
        error: error instanceof Error ? error.message : t('La liste est indisponible.'), code: error instanceof ApiError ? error.code : undefined }));
    });
  }, [path, key, accountId]);

  useEffect(() => {
    refresh();
    return () => reading.current?.abort();
  }, [refresh, revision]);
  useRevalidation(refresh);

  function update(apply: (items: T[]) => T[]) {
    if (!path) return;
    reading.current?.abort();
    setState(previous => ({ path, accountId, items: apply(previous?.path === path && previous.accountId === accountId ? previous.items ?? [] : []),
      answer: previous?.path === path && previous.accountId === accountId ? previous.answer : undefined, error: '', denied: false }));
  }

  const current = state?.path === path && state.accountId === accountId ? state : null;
  return { items: current?.items ?? null, /** Le reste de la dernière réponse. */ answer: current?.answer, error: current?.error ?? '', denied: current?.denied ?? false, code: current?.code, refresh, update };
}

/** Le serveur ne nomme que ce qui existe ; `known` dit s’il sait garder un favori et une description. */
const withNotes = (room: RoomRecord, known: boolean): RoomRecord => known ? { ...room, favorite: room.favorite ?? false, description: room.description ?? '' } : room;

type RoomReading = { rooms: ReadonlyMap<string, readonly RoomRecord[]>; errors: ReadonlyMap<string, string> };

/** Organisations du compte et salons accessibles dans chacune. */
export function useWorkspaces(accountId: string) {
  const organizations = useCollection<Organization>(organizationsPath, 'organizations', accountId);
  const [reading, setReading] = useState<RoomReading | null>(null);
  const items = organizations.items;
  const signature = items?.map(item => item.id).join(' ');
  const latest = useRef(items);
  latest.current = items;
  const active = useRef<AbortController | null>(null);

  const refreshRooms = useCallback(() => {
    if (signature === undefined) return;
    active.current?.abort();
    const read = new AbortController();
    active.current = read;
    const ids = (latest.current ?? []).map(item => item.id);
    void Promise.allSettled(ids.map(id => request<{ spaces: RoomRecord[]; roomNotes?: boolean }>(`${organizationsPath}/${encodeURIComponent(id)}/spaces`,
      read.signal, 'GET', undefined, { 'X-Canevif-Account': accountId }))).then(results => {
      if (read.signal.aborted) return;
      setReading(previous => {
        const rooms = new Map<string, readonly RoomRecord[]>();
        const errors = new Map<string, string>();
        results.forEach((result, index) => {
          const id = ids[index];
          if (result.status === 'fulfilled' && Array.isArray(result.value.spaces)) { rooms.set(id, result.value.spaces.map(room => withNotes(room, result.value.roomNotes === true))); return; }
          const failure = result.status === 'rejected' ? result.reason : undefined;
          // Un accès retiré vide la liste ; une panne garde la dernière connue.
          if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) { rooms.set(id, []); return; }
          rooms.set(id, previous?.rooms.get(id) ?? []);
          errors.set(id, failure instanceof ApiError ? failure.message : t('Certains salons n’ont pas pu être chargés.'));
        });
        return { rooms, errors };
      });
    });
  }, [accountId, signature]);

  useEffect(() => {
    refreshRooms();
    return () => active.current?.abort();
  }, [refreshRooms]);
  useRevalidation(refreshRooms);

  const rooms = useMemo<Room[] | null>(() => items && reading ? items.flatMap(organization =>
    [...reading.rooms.get(organization.id) ?? []].sort((a, b) => a.name.localeCompare(b.name, locale, { sensitivity: 'base', numeric: true })).map(room => ({
      ...room, organizationName: organization.name, canCreate: administers(organization) || organization.role !== 'guest' && room.role === 'editor',
    }))) : null, [items, reading]);

  function addRoom(room: RoomRecord) {
    setReading(previous => {
      const next = new Map(previous?.rooms);
      const others = next.get(room.organizationId) ?? [];
      const known = others.some(item => item.favorite !== undefined);
      next.set(room.organizationId, [...others.filter(item => item.id !== room.id), withNotes(room, known)]);
      return { rooms: next, errors: new Map() };
    });
    // Espace créé avec son premier salon : la relecture suit l’arrivée de l’espace dans la liste, sinon elle effacerait ce salon.
    if (latest.current?.some(item => item.id === room.organizationId)) refreshRooms();
  }

  /** L’étoile change dès la réponse, sans attendre la relecture. */
  async function toggleRoomFavorite(room: RoomRecord) {
    const { favorite } = await request<{ favorite: boolean }>(`/api/spaces/${encodeURIComponent(room.id)}/favorite`, new AbortController().signal,
      room.favorite ? 'DELETE' : 'PUT', undefined, { 'X-Canevif-Account': accountId });
    setReading(previous => previous && { ...previous, rooms: new Map([...previous.rooms].map(([id, items]) =>
      [id, items.map(item => item.id === room.id ? { ...item, favorite } : item)])) });
    refreshRooms();
  }

  function forgetRoom(roomId: string) {
    setReading(previous => previous && { ...previous, rooms: new Map([...previous.rooms].map(([id, items]) => [id, items.filter(item => item.id !== roomId)])) });
    refreshRooms();
  }

  /** Salons d’un espace ; `null` tant que les siens n’ont pas été lus. */
  const roomsOf = (organizationId: string) => reading?.rooms.has(organizationId)
    ? rooms?.filter(room => room.organizationId === organizationId) ?? null : null;
  // Une panne ne concerne que son espace : la page qui n’en montre qu’un lit la sienne.
  const roomError = (organizationId?: string) => (organizationId ? reading?.errors.get(organizationId) : [...reading?.errors.values() ?? []].at(-1)) ?? '';
  /** Espaces où créer un tableau sans salon, quand le serveur sait le faire. */
  const boardSpaces = organizations.answer && 'boardsInSpace' in organizations.answer ? items ?? undefined : undefined;
  return { organizations, boardSpaces, rooms, roomsOf, roomError, refreshRooms, addRoom, forgetRoom, toggleRoomFavorite };
}
export type Workspaces = ReturnType<typeof useWorkspaces>;
