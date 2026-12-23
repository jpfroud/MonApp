import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { roomRoleLabels, type Organization, type RoomRole } from '../home/home-data';
import { organizationsPath } from '../home/workspace-api';
import { Dialog } from '../ui';
import { useHeldAddress } from './admin-place';
import type { AdminMember } from './AdminMembers';
import { accountRequest, Feedback, useAction, useRead } from './shared';

/** Le serveur refuse au-delà. */
export const suspensionBatch = 50;
type Suspension = { userId: string; name: string; email: string; suspendedAt: string; suspendedBy: string; requestedAt: string | null; boards: number };
type Reactivation = { rooms: { name: string; role: RoomRole }[]; boards: number; owned: number; archived: number; missing: number; token: string };

const suspensionsPath = (organization: Organization) => `${organizationsPath}/${encodeURIComponent(organization.id)}/suspensions`;
const day = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' });
const plural = (value: number, one: string, many: string) => `${value} ${value < 2 ? one : many}`;

/** Un compte de l’annuaire se suspend dans l’annuaire ; le propriétaire et soi-même ne se désactivent pas. Le serveur le vérifie aussi. */
export const suspendable = (member: AdminMember, organization: Organization, accountId: string) =>
  organization.administrators === true && member.role !== 'owner' && member.userId !== accountId && !member.directory;

/** Désactiver une ou plusieurs personnes : ce qui s’arrête, ce qui reviendra, ce qui ne reviendra pas. */
export function SuspendDialog({ members, organization, accountId, restoreFocus, refresh, suspended, close }: {
  members: readonly AdminMember[]; organization: Organization; accountId: string; restoreFocus: HTMLElement;
  refresh: () => void; suspended: (notice: string) => void; close: () => void;
}) {
  const action = useAction();
  useHeldAddress(action.busy);
  const cancel = useRef<HTMLButtonElement>(null);
  const [first] = members;
  const several = members.length > 1;
  const owned = members.reduce((total, { boards }) => total + (boards?.active ?? 0), 0);
  async function confirm() {
    const done = await action.run(signal => accountRequest(accountId)(suspensionsPath(organization), signal, 'POST', { userIds: members.map(({ userId }) => userId) }),
      () => suspended(several ? `L’accès de ${members.length} personnes est désactivé.` : `L’accès de ${first.name} est désactivé.`));
    if (!done) refresh();
  }
  return <Dialog title={several ? `Désactiver ${members.length} personnes\u00a0?` : `Désactiver ${first.name}\u00a0?`} icon="people" initialFocus={cancel} restoreFocus={restoreFocus}
    dismissible={!action.busy} onClose={close}>
    {several ? <ul className="admin-chosen" aria-label="Personnes choisies">{members.map(({ userId, name, email }) => <li key={userId}><bdi>{name}</bdi> <small><bdi>{email}</bdi></small></li>)}</ul>
      : <p className="dialog-subtitle"><bdi>{first.email}</bdi></p>}
    <ul className="admin-consequences" aria-label="Ce qui change">
      <li>{several ? 'Ces personnes perdent' : 'Cette personne perd'} tout de suite l’accès à «&nbsp;{organization.name}&nbsp;», même avec un lien d’invitation. {several ? 'Leurs' : 'Ses'} autres espaces et tableaux personnels ne changent pas.</li>
      {owned > 0 && <li>{several ? 'Leurs' : 'Ses'} tableaux ne sont ni effacés ni transmis. Les autres membres y gardent leur accès.</li>}
      <li>En réactivant, vous rendrez {several ? 'leurs' : 'ses'} salons et tableaux encore présents.</li>
      <li>Ne reviendront pas&nbsp;: le rôle d’administrateur, les notes privées non révélées, les demandes d’accès, les favoris{owned > 0 && ', et les liens et jetons ouverts sur les tableaux possédés'}.</li>
    </ul>
    <Feedback error={action.error}/>
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={action.busy} onClick={close}>Annuler</button>
      <button type="button" className="button button-danger" disabled={action.busy} onClick={() => void confirm()}>{action.busy ? 'Désactivation…' : 'Désactiver'}</button></div>
  </Dialog>;
}

function ReactivateDialog({ person, organization, accountId, restoreFocus, refresh, reactivated, close }: {
  person: Suspension; organization: Organization; accountId: string; restoreFocus: HTMLElement; refresh: () => void; reactivated: () => void; close: () => void;
}) {
  const action = useAction();
  useHeldAddress(action.busy);
  const cancel = useRef<HTMLButtonElement>(null);
  const path = `${suspensionsPath(organization)}/${encodeURIComponent(person.userId)}`;
  const { data, failure, refresh: read } = useRead<Reactivation>(path, 'reactivation', accountId, true);
  async function confirm() {
    if (!data) return;
    if (!await action.run(signal => accountRequest(accountId)(path, signal, 'DELETE', { token: data.token }), reactivated)) { refresh(); read(); }
  }
  return <Dialog title={`Réactiver ${person.name}\u00a0?`} icon="people" initialFocus={cancel} restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <p className="dialog-subtitle"><bdi>{person.email}</bdi></p>
    {!data ? !failure && <p className="field-hint" role="status">Lecture de ses accès…</p> : <ul className="admin-consequences" aria-label="Ce qui revient">
      <li>Cette personne redevient simple membre de «&nbsp;{organization.name}&nbsp;».</li>
      {data.rooms.length > 0 && <li>{plural(data.rooms.length, 'salon', 'salons')}&nbsp;:
        <ul className="admin-chosen">{data.rooms.map(({ name, role }, index) => <li key={index}><bdi>{name}</bdi> <small>{roomRoleLabels[role]}</small></li>)}</ul></li>}
      {data.owned > 0 && <li>{plural(data.owned, 'tableau dont elle est propriétaire', 'tableaux dont elle est propriétaire')}, avec leur accès général.</li>}
      {data.archived > 0 && <li>{plural(data.archived, 'tableau archivé', 'tableaux archivés')} dont elle est propriétaire.</li>}
      {data.boards > 0 && <li>{plural(data.boards, 'tableau partagé avec elle', 'tableaux partagés avec elle')}.</li>}
      {data.missing > 0 && <li>{plural(data.missing, 'accès ne revient pas : le salon ou le tableau n’est plus disponible', 'accès ne reviennent pas : les salons ou les tableaux ne sont plus disponibles')}.</li>}
    </ul>}
    <Feedback error={action.error || (failure?.message ?? '')} refresh={failure ? read : undefined}/>
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={action.busy} onClick={close}>Annuler</button>
      <button type="button" className="button button-primary" disabled={action.busy || !data} onClick={() => void confirm()}>{action.busy ? 'Réactivation…' : 'Réactiver'}</button></div>
  </Dialog>;
}

/** Les personnes désactivées, celles qui demandent à revenir d’abord. */
export default function Suspensions({ organization, accountId, changed }: { organization: Organization; accountId: string; changed: () => void }) {
  const { data, failure, refresh } = useRead<Suspension[]>(suspensionsPath(organization), 'suspensions', accountId, true);
  const [opened, setOpened] = useState<{ userId: string; trigger: HTMLButtonElement } | null>(null);
  const [notice, setNotice] = useState('');
  const action = useAction();
  const summary = useRef<HTMLParagraphElement>(null);
  const people = data && [...data].sort((a, b) => Number(b.requestedAt !== null) - Number(a.requestedAt !== null));
  const requests = data?.filter(({ requestedAt }) => requestedAt).length ?? 0;
  const target = people?.find(({ userId }) => userId === opened?.userId);
  useEffect(() => { if (data && opened && !target) setOpened(null); }, [data, opened, target]);

  function finish(message: string) {
    // Le bouton utilisé disparaît avec sa ligne ou sa demande : le résumé reçoit le focus.
    flushSync(() => { setOpened(null); setNotice(message); });
    refresh();
    summary.current?.focus({ preventScroll: true });
  }
  async function decline(person: Suspension) {
    setNotice('');
    if (!await action.run(signal => accountRequest(accountId)(`${organizationsPath}/${encodeURIComponent(organization.id)}/reactivation/${encodeURIComponent(person.userId)}`, signal, 'DELETE', {}),
      () => finish(`Demande de ${person.name} refusée.`))) refresh();
  }

  return <>
    <Feedback error={failure?.message ?? ''} refresh={refresh}/>
    <Feedback error={action.error}/>
    <p ref={summary} className="admin-summary" role="status" tabIndex={-1}>{notice && <>{notice} </>}{!people ? !failure && 'Chargement des personnes désactivées…'
      : !people.length ? 'Personne n’est désactivé dans cet espace.'
        : <>{plural(people.length, 'personne désactivée', 'personnes désactivées')}{requests > 0 && `, ${plural(requests, 'demande de réactivation', 'demandes de réactivation')}`}</>}</p>
    {!!people?.length && <ul className="admin-invites" aria-label="Personnes désactivées">{people.map(person => <li key={person.userId}>
      <div><strong><bdi>{person.name}</bdi></strong><span><bdi>{person.email}</bdi></span>
        <span>Désactivation le <time dateTime={person.suspendedAt}>{day.format(new Date(person.suspendedAt))}</time> par <bdi>{person.suspendedBy}</bdi>{person.boards > 0 && ` · possède ${plural(person.boards, 'tableau', 'tableaux')}`}</span>
        {person.requestedAt && <span className="admin-request">Demande à revenir depuis le <time dateTime={person.requestedAt}>{day.format(new Date(person.requestedAt))}</time></span>}</div>
      <div className="admin-answers">
        {person.requestedAt && <button type="button" className="button button-secondary" aria-label={`Refuser la demande de ${person.name}`} disabled={action.busy} onClick={() => void decline(person)}>Refuser</button>}
        <button type="button" className="button button-primary" aria-label={`Réactiver ${person.name}`} disabled={action.busy}
          onClick={event => { setNotice(''); setOpened({ userId: person.userId, trigger: event.currentTarget }); }}>Réactiver</button></div>
    </li>)}</ul>}
    {opened && target && <ReactivateDialog person={target} organization={organization} accountId={accountId} restoreFocus={opened.trigger} refresh={refresh} close={() => setOpened(null)}
      reactivated={() => { changed(); finish(`${target.name} a retrouvé l’accès à l’espace.`); }}/>}
  </>;
}
