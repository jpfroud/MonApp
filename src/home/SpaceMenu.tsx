import { Ban, Building2, Check, ChevronDown, LayoutGrid, List, LogOut, Plus, Settings, Settings2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import BoardContextMenu, { type BoardContextAction } from '../BoardContextMenu';
import { administers, spaceInitial, type Organization, type SuspendedSpace } from './home-data';

const everySpace = 'Tous les espaces';

/** Le nom de l’espace ouvre son menu : y inviter, l’administrer, en changer. */
export default function SpaceMenu({ organizations, suspended = [], organization, choose, create, invite, manage, leave, showAll, administerAll }: {
  organizations: readonly Organization[]; /** Espaces où ce compte est désactivé. */ suspended?: readonly SuspendedSpace[]; organization?: Organization; choose: (id: string) => void; create: (trigger: HTMLButtonElement) => void;
  invite: (organization: Organization, trigger: HTMLButtonElement) => void; /** Absent dans l’administration : on y est déjà. */ manage?: (organization: Organization) => void;
  /** Administration de toute l’installation, pour les seules personnes désignées. */ administerAll?: () => void;
  /** La page de tous ses espaces. */ showAll: () => void;
  /** Un espace que l’on ne possède pas se quitte. */ leave: (organization: Organization, trigger: HTMLButtonElement) => void;
}) {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const label = organization?.name ?? (organizations.length ? everySpace : 'Personnel');
  const administered = organizations.filter(administers);
  // Sans espace choisi, le seul espace que l’on administre le reste d’ici.
  const managed = organization ? administered.find(item => item.id === organization.id) : administered.length === 1 ? administered[0] : undefined;
  const joined = organization ? [organization] : organizations;
  const departing = joined.length === 1 && joined[0].role !== 'owner' ? joined[0] : undefined;
  const actions = (anchor: HTMLButtonElement): BoardContextAction[] => [
    ...(managed ? [
      { group: 'Espace', label: `Inviter dans ${managed.name}`, icon: <UserPlus size={16}/>, run: () => invite(managed, anchor) },
      ...(manage ? [{ group: 'Espace', label: `Gérer ${managed.name}`, icon: <Settings size={16}/>, run: () => manage(managed) }] : []),
    ] : []),
    { group: 'Changer d’espace', label: organizations.length ? everySpace : label, icon: organization ? <LayoutGrid size={16}/> : <Check size={16}/>, checked: !organization, run: () => choose('') },
    ...organizations.map((item, index) => {
      // Deux espaces peuvent porter le même nom : le rang les distingue.
      const twins = organizations.slice(0, index).filter(other => other.name === item.name).length;
      return { group: 'Changer d’espace', label: twins ? `${item.name} (${twins + 1})` : item.name,
        icon: item.id === organization?.id ? <Check size={16}/> : <Building2 size={16}/>, checked: item.id === organization?.id, run: () => choose(item.id) };
    }),
    ...suspended.map(({ name }) => ({ group: 'Changer d’espace', label: `${name} (désactivé)`, icon: <Ban size={16}/>, run: showAll })),
    ...(organizations.length || suspended.length ? [{ group: 'Nouvel espace', label: 'Voir mes espaces', icon: <List size={16}/>, run: showAll }] : []),
    ...(administerAll ? [{ group: 'Nouvel espace', label: 'Administration générale', icon: <Settings2 size={16}/>, run: administerAll }] : []),
    { group: 'Nouvel espace', label: 'Créer une organisation', icon: <Plus size={16}/>, run: () => create(anchor) },
    ...(departing ? [{ group: 'Départ', label: `Quitter ${departing.name}`, icon: <LogOut size={16}/>, danger: true, run: () => leave(departing, anchor) }] : []),
  ];
  const close = (restoreFocus: boolean) => { setTrigger(null); if (restoreFocus) trigger?.focus({ preventScroll: true }); };
  return <>
    <button type="button" className="home-space" aria-label={`Espace de travail : ${label}`} aria-haspopup="menu" aria-expanded={!!trigger}
      onClick={event => { const button = event.currentTarget; setTrigger(current => current ? null : button); }}>
      <i aria-hidden="true" data-initial={spaceInitial(organization?.name ?? 'Canevif')}/><span>{label}</span><ChevronDown size={16} aria-hidden="true"/>
    </button>
    {trigger && <BoardContextMenu anchor={trigger} align="start" downward label="Espace de travail" focusChecked={!managed} close={close} actions={actions(trigger)}/>}
  </>;
}
