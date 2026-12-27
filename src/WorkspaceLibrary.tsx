import { useMemo, useState } from 'react';
import { accountRequest, Feedback, useAction } from './admin/shared';
import { SpaceGroupGrants } from './BoardGroupGrants';
import { roomRoleLabels, type Room, type RoomRecord, type RoomRole } from './home/home-data';
import { organizationsPath, request, useCollection } from './home/workspace-api';
import SpaceClassificationDefault from './SpaceClassificationDefault';
import './workspace-library.css';
import { plural, t } from './i18n/text.ts';

type Person = { userId: string; name: string; email: string };
type OrganizationMember = Person & { role: 'owner' | 'member' };
type SpaceMember = Person & { role: RoomRole };

function SpaceRoster({ space, accountId, directory, revision, changed }: {
  space: RoomRecord;
  accountId: string;
  directory: OrganizationMember[] | null;
  revision: number;
  changed: () => void;
}) {
  const path = `/api/spaces/${encodeURIComponent(space.id)}/members`;
  const roster = useCollection<SpaceMember>(path, 'members', accountId, revision);
  const action = useAction();
  const [personId, setPersonId] = useState('');
  const [role, setRole] = useState<RoomRole>('viewer');
  const selectedPerson = directory?.find(person => person.userId === personId);
  const currentRole = roster.items?.find(member => member.userId === personId)?.role;

  function change(userId: string, targetRole?: RoomRole) {
    void action.run(signal => request<{ members: SpaceMember[] }>(`${path}/${encodeURIComponent(userId)}`, signal,
      targetRole ? 'PUT' : 'DELETE', targetRole ? { role: targetRole } : undefined, { 'X-Canevif-Account': accountId }), result => {
      roster.update(() => result.members);
      roster.refresh();
      changed();
    });
  }

  return <details className="workspace-details">
    <summary>{t('Membres du salon « {name} »', { name: space.name })}</summary>
    <div className="workspace-details-content">
      <Feedback error={roster.error} refresh={roster.refresh}/>
      <Feedback error={action.error}/>
      {!roster.items && !roster.error && <p className="workspace-help" role="status">{t('Chargement des membres du salon…')}</p>}
      {roster.items?.length === 0 && <p className="workspace-help">{t('Aucun membre dans ce salon.')}</p>}
      {!!roster.items?.length && <p className="workspace-help">{plural(roster.items.length, '{count} membre', '{count} membres', { count: roster.items.length })}</p>}
      {!!roster.items?.length && <ul className="workspace-person-list" aria-label={t('Membres du salon')}>
        {roster.items.map(member => <li key={member.userId}>
          <span className="workspace-person"><strong>{member.name}</strong><span>{member.email}</span></span>
          <span className="workspace-badge">{roomRoleLabels[member.role]}</span>
          <button className="text-button workspace-remove" type="button" aria-label={t('Retirer {name} du salon', { name: member.name })} disabled={action.busy} onClick={() => change(member.userId)}>{t('Retirer')}</button>
        </li>)}
      </ul>}
      {directory && roster.items && <form className="workspace-form workspace-roster-form" onSubmit={event => {
        event.preventDefault();
        if (selectedPerson && role !== currentRole) change(selectedPerson.userId, role);
      }}>
        <label>{t('Membre de l’organisation')}<select value={selectedPerson?.userId ?? ''} disabled={action.busy} required onChange={event => {
          const userId = event.target.value;
          setPersonId(userId);
          setRole(roster.items?.find(member => member.userId === userId)?.role ?? 'viewer');
        }}>
          <option value="" disabled>{t('Choisir un membre')}</option>
          {directory.map(person => <option key={person.userId} value={person.userId}>{person.name} · {person.email}</option>)}
        </select></label>
        <label>{t('Rôle dans le salon')}<select value={role} disabled={action.busy} onChange={event => setRole(event.target.value as RoomRole)}>
          {Object.entries(roomRoleLabels).map(([option, label]) => <option key={option} value={option}>{label}</option>)}
        </select></label>
        <button className="button button-primary" type="submit" disabled={action.busy || !selectedPerson || role === currentRole}>{currentRole ? t('Enregistrer le rôle') : t('Ajouter au salon')}</button>
      </form>}
    </div>
  </details>;
}

/** Accès et réglages d’un salon, réservés au propriétaire de l’organisation. */
export function RoomAdministration({ room, accountId, refreshRooms }: { room: Room; accountId: string; refreshRooms: () => void }) {
  const directory = useCollection<OrganizationMember>(`${organizationsPath}/${encodeURIComponent(room.organizationId)}/members`, 'members', accountId);
  const settingsRequest = useMemo(() => accountRequest(accountId), [accountId]);
  return <section className="workspace-panel" aria-label={t('Accès et réglages du salon')}>
    <Feedback error={directory.error} refresh={directory.refresh}/>
    <SpaceRoster space={room} accountId={accountId} directory={directory.items} revision={0} changed={refreshRooms}/>
    <SpaceGroupGrants spaceId={room.id} accountId={accountId}/>
    <SpaceClassificationDefault key={`${accountId}:${room.id}`}
      path={`/api/spaces/${encodeURIComponent(room.id)}/classification-default`} catalogRevision={0} request={settingsRequest}/>
  </section>;
}
