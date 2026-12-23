import { ArrowDown, ArrowUp, Ban, Ellipsis, KeyRound, Pencil, Search, ShieldCheck, ShieldOff, UserCheck, UserMinus, UserPlus } from 'lucide-react';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import BoardContextMenu from '../BoardContextMenu';
import { foldText, roomRoleLabels, spaceRoleLabels, type Organization, type Room, type RoomRole, type SpaceRole } from '../home/home-data';
import { Avatar } from '../ui';
import { OwnershipOffer, RoleDialog } from './Administrators';
import AdminInvitations from './AdminInvitations';
import InviteDialog from './InviteDialog';
import { RemoveMemberDialog, RoomAccessDialog } from './MemberDialogs';
import { Feedback } from './shared';
import Suspensions, { suspendable, SuspendDialog, suspensionBatch } from './Suspensions';

export type AdminMember = {
  userId: string; name: string; email: string; role: SpaceRole;
  /** Ces champs manquent dans la réponse d’un serveur plus ancien. `direct` est le rôle donné à la personne, `role` son accès réel, groupes compris. */
  directory?: boolean; suspended?: boolean; boards?: { active: number; archived: number };
  rooms?: { id: string; role: RoomRole; direct: RoomRole | null }[];
};

const roomRoles: RoomRole[] = ['editor', 'commenter', 'viewer'];
const roleFilters = {
  all: 'Tous les rôles', owner: 'Propriétaire', administrator: 'Administrateur', guest: 'Invité', editor: 'Éditeur dans un salon', commenter: 'Commentateur dans un salon',
  viewer: 'Lecteur dans un salon', none: 'Sans salon',
};
type RoleFilter = keyof typeof roleFilters;
type StatusFilter = 'all' | 'active' | 'suspended';
type SortKey = 'name' | 'role' | 'rooms' | 'boards' | 'status';
const columns: { key: SortKey; label: string; detailed?: true }[] = [
  { key: 'name', label: 'Nom' }, { key: 'role', label: 'Rôle' }, { key: 'rooms', label: 'Accès aux salons', detailed: true },
  { key: 'boards', label: 'Tableaux possédés', detailed: true }, { key: 'status', label: 'Statut', detailed: true },
];
const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
const byName = (a: AdminMember, b: AdminMember) => collator.compare(a.name, b.name) || collator.compare(a.email, b.email);
const order: Record<SortKey, (a: AdminMember, b: AdminMember) => number> = {
  name: byName,
  role: (a, b) => roleRank[a.role] - roleRank[b.role],
  rooms: (a, b) => (a.rooms?.length ?? 0) - (b.rooms?.length ?? 0),
  boards: (a, b) => (a.boards?.active ?? 0) - (b.boards?.active ?? 0),
  status: (a, b) => Number(a.suspended ?? false) - Number(b.suspended ?? false),
};
const roleRank: Record<SpaceRole, number> = { owner: 0, administrator: 1, member: 2, guest: 3 };
const people = (count: number) => `${count} ${count < 2 ? 'membre' : 'membres'}`;

function hasRole(member: AdminMember, filter: RoleFilter) {
  if (filter === 'all') return true;
  if (filter === 'owner' || filter === 'administrator' || filter === 'guest') return member.role === filter;
  return filter === 'none' ? !member.rooms?.length : member.rooms?.some(room => room.role === filter) === true;
}

/** « Éditeur (2), Lecteur (1) » : les rôles réels de la personne, groupes d’annuaire compris. */
function accessSummary(rooms: AdminMember['rooms'] = []) {
  return roomRoles.flatMap(role => {
    const count = rooms.filter(room => room.role === role).length;
    return count ? [`${roomRoleLabels[role]}\u00a0(${count})`] : [];
  }).join(', ') || 'Aucun salon';
}

// Avec la colonne de navigation, six colonnes lisibles demandent cette largeur.
const narrowTable = '(max-width: 1239px)';
const isNarrow = () => window.matchMedia(narrowTable).matches;
function watchWidth(listener: () => void) {
  const media = window.matchMedia(narrowTable);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

function Status({ member }: { member: AdminMember }) {
  return <><span className="admin-status" data-suspended={member.suspended || undefined}>{member.suspended ? 'Suspendu' : 'Actif'}</span>
    {member.directory && <small>Géré par l’annuaire</small>}</>;
}

type Tab = 'members' | 'invites' | 'suspended';
const tabLabels: Record<Tab, string> = { members: 'Membres', invites: 'Invitations', suspended: 'Désactivés' };
type Opened = { kind: 'menu' | 'access' | 'remove' | 'administrator' | 'member' | 'owner' | 'guest'; userId: string; trigger: HTMLButtonElement };

export default function AdminMembers({ visible, organization, accountId, members, error, rooms, roomError, refreshRooms, refresh, removed }: {
  visible: boolean; organization: Organization; accountId: string; members: AdminMember[] | null; error: string; rooms: readonly Room[] | null;
  roomError: string; refreshRooms: () => void; refresh: () => void; removed: (userIds: readonly string[]) => void;
}) {
  const compact = useSyncExternalStore(watchWidth, isNarrow);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<RoleFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: 'name', descending: false });
  const [opened, setOpened] = useState<Opened | null>(null);
  const [inviting, setInviting] = useState<HTMLButtonElement | null>(null);
  const [notice, setNotice] = useState('');
  const summary = useRef<HTMLParagraphElement>(null);
  const summaryId = useId();
  const tabId = useId();
  const [tab, setTab] = useState<Tab>('members');
  const tabs = Object.keys(tabLabels).filter(id => id !== 'suspended' || organization.administrators) as Tab[];
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [suspending, setSuspending] = useState<{ userIds: readonly string[]; trigger: HTMLButtonElement } | null>(null);
  const detailed = members?.every(member => member.rooms) === true;
  const shownColumns = columns.filter(column => detailed || !column.detailed);
  const text = foldText(query.trim());
  const shown = members?.filter(member => (!text || foldText(`${member.name} ${member.email}`).includes(text))
    && (!detailed || hasRole(member, role) && (status === 'all' || (status === 'suspended') === (member.suspended === true))))
    .sort((a, b) => (sort.descending ? -1 : 1) * order[sort.key](a, b) || byName(a, b)) ?? [];
  // Une boîte modale cachée avec sa rubrique bloquerait toute la page : elle part avec elle, et ne revient pas.
  const target = visible && opened ? members?.find(member => member.userId === opened.userId) : undefined;
  useEffect(() => { if (!visible) { setOpened(null); setInviting(null); setSuspending(null); } }, [visible]);
  const mayTick = (member: AdminMember) => suspendable(member, organization, accountId);
  // Seules les lignes visibles comptent : un filtre ne cache jamais une personne sur le point d’être désactivée.
  const chosen = shown.filter(member => ticked.has(member.userId) && mayTick(member));
  const leaving = visible && suspending ? members?.filter(({ userId }) => suspending.userIds.includes(userId)) ?? [] : [];
  const tick = (userId: string) => setTicked(current => { const next = new Set(current); if (!next.delete(userId)) next.add(userId); return next; });

  const [offers, setOffers] = useState(0);
  // Un administrateur ne change pas ses propres accès et ne se retire pas d’ici : le serveur le refuse aussi.
  const locked = (member: AdminMember) => member.userId === accountId && organization.role !== 'owner';

  function dismiss() { setOpened(null); }
  function chooseTab(next: Tab) { setNotice(''); setOpened(null); setInviting(null); setSuspending(null); setTicked(new Set()); setTab(next); }
  function leave(userIds: readonly string[], message: string) {
    // La boîte ouverte retient le focus, puis le rend au bouton d’une ligne disparue : le résumé le reçoit après leur départ.
    flushSync(() => { dismiss(); setSuspending(null); setTicked(new Set()); removed(userIds); setNotice(message); });
    summary.current?.focus({ preventScroll: true });
  }
  function sortBy(key: SortKey) { setSort(current => ({ key, descending: current.key === key && !current.descending })); }
  function open(kind: Opened['kind'], member: AdminMember, trigger: HTMLButtonElement) { setNotice(''); setOpened({ kind, userId: member.userId, trigger }); }

  const tabList = <div className="admin-tabs" role="tablist" aria-label={organization.administrators ? 'Membres, invitations et personnes désactivées' : 'Membres et invitations'} onKeyDown={event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const step = event.key === 'ArrowLeft' ? -1 : 1;
    const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[tabs.length - 1] : tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
    flushSync(() => chooseTab(next));
    document.getElementById(`${tabId}-${next}`)?.focus();
  }}>{tabs.map(id => <button key={id} type="button" role="tab" id={`${tabId}-${id}`} aria-selected={tab === id} aria-controls={`${tabId}-panel`}
    tabIndex={tab === id ? 0 : -1} onClick={() => chooseTab(id)}>{tabLabels[id]}</button>)}</div>;

  return <>{tabList}<div className="admin-panel" role="tabpanel" id={`${tabId}-panel`} aria-labelledby={`${tabId}-${tab}`}>{tab === 'invites'
    ? visible && <AdminInvitations organization={organization} accountId={accountId}/> : tab === 'suspended' ? visible && <Suspensions organization={organization} accountId={accountId} changed={refresh}/> : <>
    <div className="admin-toolbar">
      <label className="admin-search"><Search size={17} aria-hidden="true"/><input type="search" value={query} aria-label="Rechercher un membre"
        placeholder="Nom ou adresse" autoComplete="off" onChange={event => setQuery(event.currentTarget.value)}/></label>
      {detailed && <>
        <label className="library-select"><span>Rôle</span><select value={role} onChange={event => setRole(event.currentTarget.value as RoleFilter)}>
          {Object.entries(roleFilters).filter(([value]) => value !== 'administrator' && value !== 'guest' || organization.administrators).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="library-select"><span>Statut</span><select value={status} onChange={event => setStatus(event.currentTarget.value as StatusFilter)}>
          <option value="all">Tous les statuts</option><option value="active">Actif</option><option value="suspended">Suspendu</option></select></label>
      </>}
      {compact && <div className="admin-sort"><label className="library-select"><span>Trier par</span><select value={sort.key} onChange={event => sortBy(event.currentTarget.value as SortKey)}>
        {shownColumns.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}</select></label>
        <button type="button" className="home-icon" aria-label={`Trier en ordre ${sort.descending ? 'croissant' : 'décroissant'}`} title="Inverser l’ordre"
          onClick={() => sortBy(sort.key)}>{sort.descending ? <ArrowDown size={17} aria-hidden="true"/> : <ArrowUp size={17} aria-hidden="true"/>}</button></div>}
      <button type="button" className="button button-primary" onClick={event => setInviting(event.currentTarget)}><UserPlus size={17} aria-hidden="true"/> Inviter</button>
    </div>
    <Feedback error={error} refresh={refresh}/>
    {organization.administrators && organization.role === 'owner' && <OwnershipOffer organization={organization} accountId={accountId} revision={offers} changed={refresh}/>}
    <p id={summaryId} ref={summary} className="admin-summary" role="status" tabIndex={-1}>{notice && <>{notice} </>}{!members ? !error && 'Chargement des membres…'
      : shown.length === members.length ? people(members.length) : `${people(shown.length)} sur ${members.length}`}</p>
    {chosen.length > 0 && <div className="admin-selection" role="group" aria-label="Membres cochés">
      <span>{chosen.length === 1 ? '1 membre coché' : `${chosen.length} membres cochés`}{chosen.length > suspensionBatch && ` : ${suspensionBatch} au plus à la fois`}</span>
      <button type="button" className="button button-secondary" onClick={() => setTicked(new Set())}>Tout décocher</button>
      <button type="button" className="button button-danger" disabled={chosen.length > suspensionBatch}
        onClick={event => { setNotice(''); setSuspending({ userIds: chosen.map(({ userId }) => userId), trigger: event.currentTarget }); }}>Désactiver</button></div>}
    {!!shown.length && <table className="admin-table" data-compact={compact || undefined} aria-label="Membres de l’espace" aria-describedby={summaryId}>
      <thead><tr>
        {compact ? <th scope="col">Membre</th> : shownColumns.map(({ key, label }) => {
          const Arrow = sort.key === key && sort.descending ? ArrowDown : ArrowUp;
          return <th key={key} scope="col" aria-sort={sort.key === key ? sort.descending ? 'descending' : 'ascending' : undefined}>
            <button type="button" onClick={() => sortBy(key)}>{label} <Arrow size={14} aria-hidden="true"/></button></th>;
        })}
        <th scope="col"><span className="sr-only">Actions</span></th>
      </tr></thead>
      <tbody>{shown.map(member => {
        const roleLabel = spaceRoleLabels[member.role];
        const boards = member.boards ?? { active: 0, archived: 0 };
        const roomNames = member.rooms?.map(({ id }) => rooms?.find(room => room.id === id)?.name).filter(Boolean).join(', ');
        return <tr key={member.userId}>
          <th scope="row"><span className="admin-person">{organization.administrators && <span className="admin-tick">{mayTick(member) && <label><input type="checkbox"
            aria-label={`Cocher ${member.name}`} checked={ticked.has(member.userId)} onChange={() => tick(member.userId)}/></label>}</span>}<Avatar name={member.name} decorative/><span><strong><bdi>{member.name}</bdi></strong><span><bdi>{member.email}</bdi></span>
            {compact && <small>{roleLabel}{detailed && ` · ${accessSummary(member.rooms)}`}{member.suspended && ' · Suspendu'}</small>}</span></span></th>
          {!compact && <td>{roleLabel}</td>}
          {!compact && detailed && <>
            <td>{accessSummary(member.rooms)}{roomNames && <small className="admin-rooms" title={roomNames}>{roomNames}</small>}</td>
            <td>{boards.active}{boards.archived > 0 && <small>{boards.archived} {boards.archived === 1 ? 'archivé' : 'archivés'}</small>}</td>
            <td><Status member={member}/></td>
          </>}
          <td className="admin-row-actions">
            {!compact && detailed && !locked(member) && <button type="button" className="home-icon" aria-label={`Modifier les accès de ${member.name}`} title="Modifier les accès"
              onClick={event => open('access', member, event.currentTarget)}><Pencil size={17} aria-hidden="true"/></button>}
            {(member.role !== 'owner' || compact && detailed) && <button type="button" className="home-icon" aria-label={`Actions pour ${member.name}`} title="Actions" aria-haspopup="menu"
              aria-expanded={opened?.kind === 'menu' && opened.userId === member.userId} onClick={event => {
                if (opened?.kind === 'menu' && opened.userId === member.userId) dismiss(); else open('menu', member, event.currentTarget);
              }}><Ellipsis size={18} aria-hidden="true"/></button>}
          </td>
        </tr>;
      })}</tbody>
    </table>}
    {!!shown.length && <p className="field-hint">Les adresses sont déclarées par les personnes ou par l’annuaire. Canevif ne les vérifie pas.</p>}
    {members && !shown.length && <p className="admin-empty">Aucun membre ne correspond. <button type="button" className="text-button"
      onClick={() => { setQuery(''); setRole('all'); setStatus('all'); }}>Effacer les filtres</button></p>}
    {opened?.kind === 'menu' && target && <BoardContextMenu anchor={opened.trigger} align="end" downward label={`Actions pour ${target.name}`}
      close={restoreFocus => { dismiss(); if (restoreFocus) opened.trigger.focus({ preventScroll: true }); }} actions={[
        ...(detailed && !locked(target) ? [{ label: 'Modifier les accès', icon: <Pencil size={16}/>, run: () => open('access', target, opened.trigger) }] : []),
        ...(organization.administrators && target.role === 'member' && !target.suspended ? [{ group: 'Administration', label: 'Nommer administrateur', icon: <ShieldCheck size={16}/>, run: () => open('administrator', target, opened.trigger) }] : []),
        ...(target.role === 'administrator' ? [{ group: 'Administration', label: 'Retirer l’administration', icon: <ShieldOff size={16}/>, run: () => open('member', target, opened.trigger) }] : []),
        ...(target.role === 'guest' ? [{ group: 'Administration', label: 'Convertir en membre', icon: <UserCheck size={16}/>, run: () => open('member', target, opened.trigger) }] : []),
        ...(organization.administrators && ['member', 'administrator'].includes(target.role) && target.userId !== accountId && !target.directory
          ? [{ group: 'Administration', label: 'Convertir en invité', icon: <UserPlus size={16}/>, run: () => open('guest', target, opened.trigger) }] : []),
        ...(organization.administrators && organization.role === 'owner' && !['owner', 'guest'].includes(target.role) && !target.suspended
          ? [{ group: 'Administration', label: 'Proposer de céder l’espace', icon: <KeyRound size={16}/>, run: () => open('owner', target, opened.trigger) }] : []),
        ...(mayTick(target) ? [{ group: 'Retrait', label: 'Désactiver', icon: <Ban size={16}/>, run: () => { dismiss(); setSuspending({ userIds: [target.userId], trigger: opened.trigger }); } }] : []),
        ...(target.role === 'owner' || locked(target) ? [] : [{ group: 'Retrait', label: 'Retirer de l’espace', icon: <UserMinus size={16}/>, danger: true, run: () => open('remove', target, opened.trigger) }]),
      ]}/>}
    {opened?.kind === 'access' && target && <RoomAccessDialog member={target} rooms={rooms} roomError={roomError} refreshRooms={refreshRooms} accountId={accountId} restoreFocus={opened.trigger} refresh={refresh}
      saved={() => setNotice(`Accès de ${target.name} enregistrés.`)} close={dismiss}/>}
    {(opened?.kind === 'administrator' || opened?.kind === 'member' || opened?.kind === 'owner' || opened?.kind === 'guest') && target && <RoleDialog member={target} change={opened.kind} organization={organization} accountId={accountId}
      restoreFocus={opened.trigger} refresh={refresh} saved={message => { setNotice(message); setOffers(value => value + 1); dismiss(); refresh(); }} close={dismiss}/>}
    {opened?.kind === 'remove' && target && <RemoveMemberDialog member={target} members={members ?? []} organization={organization} accountId={accountId} restoreFocus={opened.trigger} refresh={refresh}
      removed={() => leave([target.userId], `${target.name} n’a plus accès à l’espace.`)} close={dismiss}/>}
    {suspending && leaving.length > 0 && <SuspendDialog members={leaving} organization={organization} accountId={accountId} restoreFocus={suspending.trigger} refresh={refresh}
      suspended={message => leave(suspending.userIds, message)} close={() => setSuspending(null)}/>}
    {visible && inviting && <InviteDialog organization={organization} accountId={accountId} restoreFocus={inviting} close={() => setInviting(null)}/>}
  </>}</div></>;
}
