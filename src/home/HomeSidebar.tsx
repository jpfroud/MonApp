import { Archive, ChevronDown, Clock, DoorOpen, House, LayoutGrid, LayoutTemplate, Plus, Settings, Settings2, Star, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { administers, favoriteRoomsFirst, type HomeView, type Organization, type Room, type SuspendedSpace } from './home-data';
import SpaceMenu from './SpaceMenu';
import { t } from '../i18n/text.ts';

/** « Nouveau tableau » et la flèche de ses autres créations. */
export function CreateButtons({ disabled, menuOpen, create, toggleMenu }: {
  disabled: boolean; menuOpen: boolean; create: () => void; toggleMenu: (trigger: HTMLButtonElement) => void;
}) {
  return <div className="home-create">
    <button type="button" id="create-board" disabled={disabled} onClick={create}><Plus size={18} aria-hidden="true"/>{' '}{t('Nouveau tableau')}</button>
    <button type="button" id="create-more" aria-label={t('Autres créations')} title={t('Autres créations')} aria-haspopup="menu" aria-expanded={menuOpen}
      onClick={event => toggleMenu(event.currentTarget)}><ChevronDown size={17} aria-hidden="true"/></button>
  </div>;
}

export default function HomeSidebar({ create, view, room, rooms, counts, organizations, suspended, organizationId, chooseOrganization, createOrganization, invite, leave, administerAll, go, openRoom, canDrop, drop, openArchives, openTemplates }: {
  create: ReactNode; view: HomeView; room?: Room; rooms: readonly Room[] | null; counts: { favorites: number; boards: number };
  organizations: readonly Organization[] | null; suspended: readonly SuspendedSpace[]; organizationId: string; chooseOrganization: (id: string) => void; createOrganization: (trigger: HTMLButtonElement) => void;
  /** Ouvre l’invitation dans un espace dont ce compte est propriétaire. */
  invite: (organization: Organization, trigger: HTMLButtonElement) => void;
  leave: (organization: Organization, trigger: HTMLButtonElement) => void; administerAll?: () => void;
  go: (view: HomeView, change?: { organizationId: string }) => void; openRoom: (room: Room) => void;
  /** Une tuile de tableau glissée peut être déposée sur ce salon. */ canDrop: (room: Room) => boolean; drop: (room: Room) => void; openArchives: (trigger: HTMLButtonElement) => void;
  /** Absent si le serveur ne propose pas de modèles. */ openTemplates?: (trigger: HTMLButtonElement) => void;
}) {
  const organization = organizations?.find(item => item.id === organizationId);
  const entry = (target: HomeView, text: string, Icon: LucideIcon, count?: number) => <li><button type="button" className="home-entry"
    aria-current={view === target || (target === 'rooms' && view === 'room') ? 'page' : undefined} onClick={() => go(target)}>
    <Icon size={18} aria-hidden="true"/><span>{text}</span>{!!count && <small aria-hidden="true">{count}</small>}</button></li>;
  return <>
    {create}
    <ul>
      {entry('home', t('Accueil'), House)}
      {entry('recent', t('Récents'), Clock)}
      {entry('favorites', t('Favoris'), Star, counts.favorites)}
      {openTemplates && <li><button type="button" className="home-entry" aria-haspopup="dialog" onClick={event => openTemplates(event.currentTarget)}>
        <LayoutTemplate size={18} aria-hidden="true"/><span>{t('Modèles')}</span></button></li>}
    </ul>
    <div className="home-side-section">
      <SpaceMenu organizations={organizations ?? []} suspended={suspended} organization={organization} choose={chooseOrganization} create={createOrganization}
        invite={invite} leave={leave} administerAll={administerAll} showAll={() => go('spaces')} manage={item => go('organization', { organizationId: item.id })}/>
      <ul>
        {entry('boards', t('Tableaux'), LayoutGrid, counts.boards)}
        {entry('rooms', t('Salons'), DoorOpen, rooms?.length)}
      </ul>
      {!!rooms?.length && <ul className="home-side-rooms" aria-label={t('Accès rapide aux salons')}>{favoriteRoomsFirst(rooms).slice(0, 8).map(item => <li key={item.id}>
        <button type="button" className="home-entry" aria-current={room?.id === item.id ? 'true' : undefined} title={item.name} onClick={() => openRoom(item)}
          data-droppable={canDrop(item) || undefined} onDragOver={event => { if (canDrop(item)) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } }}
          onDrop={event => { if (canDrop(item)) { event.preventDefault(); drop(item); } }}>
          <i data-tone={roomTone(item.id)} aria-hidden="true"/><span>{item.name}</span></button></li>)}</ul>}
      {administers(organization) && <ul>{entry('organization', t('Administration de l’espace'), Settings)}</ul>}
    </div>
    {administerAll && <button type="button" className="home-entry home-side-application" onClick={administerAll}>
      <Settings2 size={18} aria-hidden="true"/><span>{t('Administration générale')}</span></button>}
    <button type="button" className="home-entry home-side-archives" onClick={event => openArchives(event.currentTarget)}>
      <Archive size={18} aria-hidden="true"/><span>{t('Tableaux archivés')}</span></button>
  </>;
}

/** Teinte stable d’un salon, tirée de son identifiant. */
export function roomTone(id: string) {
  let sum = 0;
  for (const character of id) sum = (sum * 31 + character.charCodeAt(0)) % 997;
  return sum % 6;
}
