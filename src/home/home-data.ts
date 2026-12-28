import type { BoardSummary } from '../model';
import { locale, plural, t } from '../i18n/text.ts';

export type HomeView = 'home' | 'recent' | 'favorites' | 'boards' | 'rooms' | 'room' | 'search' | 'spaces' | 'account' | 'people' | 'person' | 'organization' | 'application';
export type RoomRole = 'viewer' | 'commenter' | 'editor';
export type SpaceRole = 'owner' | 'administrator' | 'member' | 'guest';
/** `administrators` : l’installation a activé l’administration à plusieurs. */
export type Organization = { id: string; name: string; role: SpaceRole; administrators?: true; ai?: true; createsRooms?: true };
/** Un espace où ce compte est désactivé, et l’état de sa demande d’y revenir. */
export type SuspendedSpace = { id: string; name: string; request: 'none' | 'pending' | 'declined' };
export const spaceRoleLabels: Record<SpaceRole, string> = { owner: t('Propriétaire'), administrator: t('Administrateur'), member: t('Membre'), guest: t('Invité') };
/** Seul endroit de l’interface qui décide qui administre un espace ; le serveur le vérifie à chaque demande. */
export const administers = (organization: Pick<Organization, 'role'> | undefined) => organization?.role === 'owner' || organization?.role === 'administrator';
/** Un membre crée ses salons, sauf si l’espace le réserve à qui l’administre. */
export const createsRooms = (organization: Pick<Organization, 'role' | 'createsRooms'>) => administers(organization) || organization.createsRooms === true;
/** `favorite` et `description` sont absents quand le serveur ne sait pas les garder. */
export type RoomRecord = { id: string; name: string; organizationId: string; role: RoomRole | null; favorite?: boolean; description?: string };
export type Room = RoomRecord & { canCreate: boolean; organizationName: string };
export type RoomFilter = 'all' | 'create' | 'read' | 'favorites';

export const roomRoleLabels: Record<RoomRole, string> = { viewer: t('Lecteur'), commenter: t('Commentateur'), editor: t('Éditeur') };
export const untitledBoard = t('Tableau sans titre');
export const proposedSpaceName = (userName: string) => t('Espace de {userName}', { userName }).slice(0, 120);
/** Première lettre d’un nom d’espace, entière même quand c’est un émoji. */
export const spaceInitial = (name: string) => [...name.trim()][0]?.toLocaleUpperCase(locale);

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const longDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });

/** « il y a 5 min », « hier », puis la date au-delà d’une semaine ; vide si la date est illisible. */
export function relativeDate(value: string | number, now = Date.now()) {
  const date = new Date(value);
  const time = date.valueOf();
  if (Number.isNaN(time)) return '';
  const age = Math.max(0, now - time);
  if (age < minute) return t('à l’instant');
  if (age < hour) return t('il y a {count} min', { count: Math.floor(age / minute) });
  const today = new Date(now);
  const days = Math.round((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
    - Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) / day);
  if (days < 1) return t('il y a {count} h', { count: Math.floor(age / hour) });
  if (days === 1) return t('hier');
  return days < 7 ? t('il y a {days} jours', { days }) : t('le {date}', { date: longDate.format(date) });
}

export function countBoards(count: number) {
  return count === 0 ? t('Aucun tableau') : plural(count, '1 tableau', '{count} tableaux', { count });
}

/** Texte comparable sans accents, casse ni ligature : « coeur » trouve « cœur ». */
export function foldText(value: string) {
  return value.normalize('NFD').replace(/\p{Mark}/gu, '').toLocaleLowerCase(locale).replaceAll('œ', 'oe').replaceAll('æ', 'ae');
}

/** Chaque mot cherché, même incomplet, doit se trouver dans le texte ; leur ordre et la ponctuation ne comptent pas. */
export function matchesWords(value: string, query: string) {
  const text = foldText(value);
  return foldText(query).split(/[^\p{L}\p{N}]+/u).every(word => text.includes(word))
    && (/[\p{L}\p{N}]/u.test(query) || text.includes(query.trim()));
}

export function matchesBoard(board: Pick<BoardSummary, 'name' | 'description'>, query: string) {
  return matchesWords(`${board.name} ${board.description ?? ''}`, query);
}

/** Les tableaux ouverts récemment d’abord ; les autres gardent leur ordre. */
export function openedFirst(boards: readonly BoardSummary[], openings: Openings) {
  return [...boards].sort((a, b) => (openings[b.id] ?? 0) - (openings[a.id] ?? 0));
}

export function filterRooms(rooms: readonly Room[], filter: RoomFilter, query = '') {
  return rooms.filter(room => (filter === 'all' || (filter === 'favorites' ? room.favorite === true : room.canCreate === (filter === 'create')))
    && matchesWords(`${room.name} ${room.description ?? ''}`, query));
}

export type Openings = Readonly<Record<string, number>>;
const openingLimit = 60;
type OpeningKind = 'boards' | 'rooms';
const openingsKey = (accountId: string, kind: OpeningKind) => `canevif:recent-${kind}:${accountId}`;

export function parseOpenings(raw: string | null): Openings {
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, number] =>
      typeof entry[1] === 'number' && Number.isFinite(entry[1])));
  } catch { return {}; }
}

export function addOpening(openings: Openings, boardId: string, time: number): Openings {
  return Object.fromEntries(Object.entries({ ...openings, [boardId]: time }).sort((a, b) => b[1] - a[1]).slice(0, openingLimit));
}

/** Les ouvertures restent dans ce navigateur : le serveur ne les connaît pas. */
export function readOpenings(accountId: string, kind: OpeningKind = 'boards'): Openings {
  try { return parseOpenings(window.localStorage.getItem(openingsKey(accountId, kind))); } catch { return {}; }
}

export function rememberOpening(accountId: string, id: string, kind: OpeningKind = 'boards') {
  try {
    window.localStorage.setItem(openingsKey(accountId, kind), JSON.stringify(addOpening(readOpenings(accountId, kind), id, Date.now())));
  } catch { /* Sans stockage, l’accueil montre les dernières modifications. */ }
}

/** Les trois derniers salons ouverts d’abord ; les autres gardent leur ordre alphabétique. */
export function recentRoomsFirst<T extends { id: string }>(rooms: readonly T[], openings: Openings): T[] {
  const recent = rooms.filter(room => openings[room.id] !== undefined).sort((a, b) => openings[b.id] - openings[a.id]).slice(0, 3);
  return [...recent, ...rooms.filter(room => !recent.includes(room))];
}

/** Accès rapide : les salons marqués d’une étoile, puis les autres, chacun dans son ordre. */
export function favoriteRoomsFirst<T extends { favorite?: boolean }>(rooms: readonly T[]): T[] {
  return [...rooms.filter(room => room.favorite), ...rooms.filter(room => !room.favorite)];
}

export function openedBoards(boards: readonly BoardSummary[], openings: Openings): BoardSummary[] {
  return boards.filter(board => openings[board.id] !== undefined).sort((a, b) => openings[b.id] - openings[a.id]);
}

/** Accueil : les tableaux ouverts, puis ceux qui ont changé sans avoir été ouverts ici. Aucun ne paraît deux fois. */
export function homeSections(boards: readonly BoardSummary[], openings: Openings, limit = 8) {
  const opened = openedBoards(boards, openings).slice(0, limit);
  const shown = new Set(opened.map(board => board.id));
  return { opened, changed: boards.filter(board => !shown.has(board.id)).slice(0, limit) };
}
