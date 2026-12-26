import type { BoardLibrarySort } from '../board-library-results';
import type { HomeView, RoomFilter } from './home-data';

type Place = { view: HomeView; organizationId: string; roomId?: string };
type Preferences = { sort: BoardLibrarySort; roomFilter: RoomFilter };
const key = (accountId: string) => `canevif:home:${accountId}`;
const pages: readonly HomeView[] = ['home', 'recent', 'favorites', 'boards', 'rooms', 'room', 'spaces'];
const sorts: readonly BoardLibrarySort[] = ['modified', 'created', 'name'];
const filters: readonly RoomFilter[] = ['all', 'create', 'read', 'favorites'];

function read(storage: () => Storage, accountId: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(storage().getItem(key(accountId)) ?? '{}');
    return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
  } catch { return {}; }
}
function write(storage: () => Storage, accountId: string, value: object) {
  try { storage().setItem(key(accountId), JSON.stringify(value)); } catch { /* Sans stockage, l’accueil s’ouvre comme la première fois. */ }
}

/** L’onglet garde sa page ; un nouvel onglet s’ouvre sur l’accueil. L’espace et le tri, eux, suivent le compte dans ce navigateur. */
export function readHomePlace(accountId: string): Place {
  const { view, roomId, organizationId: tabOrganization } = read(() => window.sessionStorage, accountId);
  const { organizationId } = read(() => window.localStorage, accountId);
  const chosen = typeof tabOrganization === 'string' ? tabOrganization : typeof organizationId === 'string' ? organizationId : '';
  const page = pages.find(item => item === view) ?? 'home';
  return page !== 'room' ? { view: page, organizationId: chosen } : typeof roomId === 'string' ? { view: page, roomId, organizationId: chosen } : { view: 'rooms', organizationId: chosen };
}

export function readHomePreferences(accountId: string): Preferences {
  const { sort, roomFilter } = read(() => window.localStorage, accountId);
  return { sort: sorts.find(item => item === sort) ?? 'modified', roomFilter: filters.find(item => item === roomFilter) ?? 'all' };
}

export function rememberHome(accountId: string, { view, organizationId, roomId }: Place, preferences: Preferences) {
  // L’administration a son adresse ; une recherche ne se retrouve pas.
  write(() => window.sessionStorage, accountId, { view: pages.includes(view) ? view : 'home', organizationId, roomId });
  write(() => window.localStorage, accountId, { organizationId, ...preferences });
}
