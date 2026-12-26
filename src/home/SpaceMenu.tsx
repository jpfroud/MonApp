import { Ban, Building2, ChevronDown, LayoutGrid, List, LogOut, Plus, Settings, Settings2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import BoardContextMenu, { type BoardContextAction } from '../BoardContextMenu';
import { administers, spaceInitial, type Organization, type SuspendedSpace } from './home-data';
import { t } from '../i18n/text.ts';

const everySpace = t('Tous les espaces');

/** Le nom de l’espace ouvre son menu : y inviter, l’administrer, en changer. */
export default function SpaceMenu({ organizations, suspended = [], organization, choose, create, invite, manage, leave, showAll, administerAll }: {
  organizations: readonly Organization[]; /** Espaces où ce compte est désactivé. */ suspended?: readonly SuspendedSpace[]; organization?: Organization; choose: (id: string) => void; create: (trigger: HTMLButtonElement) => void;
  invite: (organization: Organization, trigger: HTMLButtonElement) => void; /** Absent dans l’administration : on y est déjà. */ manage?: (organization: Organization) => void;
  /** Administration de toute l’installation, pour les seules personnes désignées. */ administerAll?: () => void;
  /** La page de tous ses espaces. */ showAll: () => void;
  /** Un espace que l’on ne possède pas se quitte. */ leave: (organization: Organization, trigger: HTMLButtonElement) => void;
}) {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const label = organization?.name ?? (organizations.length ? everySpace : t('Personnel'));
  const administered = organizations.filter(administers);
  // Sans espace choisi, le seul espace que l’on administre le reste d’ici.
  const managed = organization ? administered.find(item => item.id === organization.id) : administered.length === 1 ? administered[0] : undefined;
  const joined = organization ? [organization] : organizations;
  const departing = joined.length === 1 && joined[0].role !== 'owner' ? joined[0] : undefined;
  const actions = (anchor: HTMLButtonElement): BoardContextAction[] => [
    ...(managed ? [
      { group: t('Espace'), label: t('Inviter dans {name}', { name: managed.name }), icon: <UserPlus size={16}/>, run: () => invite(managed, anchor) },
      ...(manage ? [{ group: t('Espace'), label: t('Gérer {name}', { name: managed.name }), icon: <Settings size={16}/>, run: () => manage(managed) }] : []),
    ] : []),
    { group: t('Changer d’espace'), label: organizations.length ? everySpace : label, icon: <LayoutGrid size={16}/>, checked: !organization, run: () => choose('') },
    ...organizations.map((item, index) => {
      // Deux espaces peuvent porter le même nom : le rang les distingue.
      const twins = organizations.slice(0, index).filter(other => other.name === item.name).length;
      return { group: t('Changer d’espace'), label: twins ? `${item.name} (${twins + 1})` : item.name,
        icon: <Building2 size={16}/>, checked: item.id === organization?.id, run: () => choose(item.id) };
    }),
    ...suspended.map(({ name }) => ({ group: t('Changer d’espace'), label: t('{name} (désactivé)', { name }), icon: <Ban size={16}/>, run: showAll })),
    ...(organizations.length || suspended.length ? [{ group: t('Nouvel espace'), label: t('Voir mes espaces'), icon: <List size={16}/>, run: showAll }] : []),
    ...(administerAll ? [{ group: t('Nouvel espace'), label: t('Administration générale'), icon: <Settings2 size={16}/>, run: administerAll }] : []),
    { group: t('Nouvel espace'), label: t('Créer une organisation'), icon: <Plus size={16}/>, run: () => create(anchor) },
    ...(departing ? [{ group: t('Départ'), label: t('Quitter {name}', { name: departing.name }), icon: <LogOut size={16}/>, danger: true, run: () => leave(departing, anchor) }] : []),
  ];
  const close = (restoreFocus: boolean) => { setTrigger(null); if (restoreFocus) trigger?.focus({ preventScroll: true }); };
  return <>
    <button type="button" className="home-space" aria-label={t('Espace de travail : {label}', { label })} aria-haspopup="menu" aria-expanded={!!trigger}
      onClick={event => { const button = event.currentTarget; setTrigger(current => current ? null : button); }}>
      <i aria-hidden="true" data-initial={spaceInitial(organization?.name ?? 'Canevif')}/><span>{label}</span><ChevronDown size={16} aria-hidden="true"/>
    </button>
    {trigger && <BoardContextMenu anchor={trigger} align="start" downward label={t('Espace de travail')} focusChecked={!managed} close={close} actions={actions(trigger)}/>}
  </>;
}
