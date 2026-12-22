import { Archive, ChevronDown, Clock, DoorOpen, House, LayoutGrid, Plus, Settings, Star, type LucideIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import type { HomeView, Organization, Room } from './home-data';

/** « Nouveau tableau » et la flèche de ses autres créations. */
export function CreateButtons({ disabled, menuOpen, create, toggleMenu }: {
  disabled: boolean; menuOpen: boolean; create: () => void; toggleMenu: (trigger: HTMLButtonElement) => void;
}) {
  return <div className="home-create">
    <button type="button" id="create-board" disabled={disabled} onClick={create}><Plus size={18} aria-hidden="true"/> Nouveau tableau</button>
    <button type="button" id="create-more" aria-label="Autres créations" title="Autres créations" aria-haspopup="menu" aria-expanded={menuOpen}
      onClick={event => toggleMenu(event.currentTarget)}><ChevronDown size={17} aria-hidden="true"/></button>
  </div>;
}

export default function HomeSidebar({ create, view, room, rooms, counts, organizations, organizationId, chooseOrganization, createOrganization, go, openRoom, openArchives }: {
  create: ReactNode; view: HomeView; room?: Room; rooms: readonly Room[] | null; counts: { favorites: number; boards: number };
  organizations: readonly Organization[] | null; organizationId: string; chooseOrganization: (id: string) => void; createOrganization: (trigger: HTMLButtonElement) => void;
  go: (view: HomeView) => void; openRoom: (room: Room) => void; openArchives: (trigger: HTMLButtonElement) => void;
}) {
  const label = useId();
  const organization = organizations?.find(item => item.id === organizationId);
  const entry = (target: HomeView, text: string, Icon: LucideIcon, count?: number) => <li><button type="button" className="home-entry"
    aria-current={view === target || (target === 'rooms' && view === 'room') ? 'page' : undefined} onClick={() => go(target)}>
    <Icon size={18} aria-hidden="true"/><span>{text}</span>{!!count && <small aria-hidden="true">{count}</small>}</button></li>;
  return <>
    {create}
    <ul>
      {entry('home', 'Accueil', House)}
      {entry('recent', 'Récents', Clock)}
      {entry('favorites', 'Favoris', Star, counts.favorites)}
    </ul>
    <div className="home-side-section">
      <label className="home-workspace"><span id={label}>Espace de travail</span>
        <span className="home-workspace-select">
          <i aria-hidden="true">{(organization?.name.trim()[0] ?? 'C').toLocaleUpperCase('fr')}</i>
          <select aria-label="Organisation" aria-describedby={label} value={organization?.id ?? ''} onChange={event => chooseOrganization(event.currentTarget.value)}>
            <option value="">Tous les espaces</option>
            {organizations?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden="true"/>
        </span></label>
      <ul>
        {entry('boards', 'Tableaux', LayoutGrid, counts.boards)}
        {entry('rooms', 'Salons', DoorOpen, rooms?.length)}
      </ul>
      {!!rooms?.length && <ul className="home-side-rooms" aria-label="Accès rapide aux salons">{rooms.slice(0, 8).map(item => <li key={item.id}>
        <button type="button" className="home-entry" aria-current={room?.id === item.id ? 'true' : undefined} title={item.name} onClick={() => openRoom(item)}>
          <i data-tone={roomTone(item.id)} aria-hidden="true"/><span>{item.name}</span></button></li>)}</ul>}
      {organization?.role === 'owner' && <ul>{entry('organization', 'Gérer l’organisation', Settings)}</ul>}
      <button type="button" className="home-side-link" onClick={event => createOrganization(event.currentTarget)}>
        <Plus size={15} aria-hidden="true"/> Créer une organisation</button>
    </div>
    <button type="button" className="home-entry home-side-archives" onClick={event => openArchives(event.currentTarget)}>
      <Archive size={18} aria-hidden="true"/><span>Tableaux archivés</span></button>
  </>;
}

/** Teinte stable d’un salon, tirée de son identifiant. */
export function roomTone(id: string) {
  let sum = 0;
  for (const character of id) sum = (sum * 31 + character.charCodeAt(0)) % 997;
  return sum % 6;
}
