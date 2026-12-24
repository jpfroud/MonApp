import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { roomRoleLabels, type Organization, type RoomRole } from '../home/home-data';
import { organizationsPath } from '../home/workspace-api';
import { Dialog } from '../ui';
import { useHeldAddress } from './admin-place';
import type { AdminMember } from './AdminMembers';
import { accountRequest, Feedback, useAction, useRead } from './shared';
import { locale, plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

/** Le serveur refuse au-delà. */
export const suspensionBatch = 50;
type Suspension = { userId: string; name: string; email: string; suspendedAt: string; suspendedBy: string; requestedAt: string | null; boards: number };
type Reactivation = { rooms: { name: string; role: RoomRole }[]; boards: number; owned: number; archived: number; missing: number; token: string };

const suspensionsPath = (organization: Organization) => `${organizationsPath}/${encodeURIComponent(organization.id)}/suspensions`;
const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });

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
      () => suspended(several ? t('L’accès de {count} personnes est désactivé.', { count: members.length }) : t('L’accès de {name} est désactivé.', { name: first.name })));
    if (!done) refresh();
  }
  return <Dialog title={several ? t('Désactiver {count} personnes\u00a0?', { count: members.length }) : t('Désactiver {name}\u00a0?', { name: first.name })} icon="people" initialFocus={cancel} restoreFocus={restoreFocus}
    dismissible={!action.busy} onClose={close}>
    {several ? <ul className="admin-chosen" aria-label={t('Personnes choisies')}>{members.map(({ userId, name, email }) => <li key={userId}><bdi>{name}</bdi> <small><bdi>{email}</bdi></small></li>)}</ul>
      : <p className="dialog-subtitle"><bdi>{first.email}</bdi></p>}
    <ul className="admin-consequences" aria-label={t('Ce qui change')}>
      <li>{several ? t('Ces personnes perdent tout de suite l’accès à «\u00a0{name}\u00a0», même avec un lien d’invitation. Leurs autres espaces et tableaux personnels ne changent pas.', { name: organization.name })
        : t('Cette personne perd tout de suite l’accès à «\u00a0{name}\u00a0», même avec un lien d’invitation. Ses autres espaces et tableaux personnels ne changent pas.', { name: organization.name })}</li>
      {owned > 0 && <li>{several ? t('Leurs tableaux ne sont ni effacés ni transmis. Les autres membres y gardent leur accès.') : t('Ses tableaux ne sont ni effacés ni transmis. Les autres membres y gardent leur accès.')}</li>}
      <li>{several ? t('En réactivant, vous rendrez leurs salons et tableaux encore présents.') : t('En réactivant, vous rendrez ses salons et tableaux encore présents.')}</li>
      <li>{owned > 0 ? t('Ne reviendront pas\u00a0: le rôle d’administrateur, les notes privées non révélées, les demandes d’accès, les favoris, et les liens et jetons ouverts sur les tableaux possédés.')
        : t('Ne reviendront pas\u00a0: le rôle d’administrateur, les notes privées non révélées, les demandes d’accès, les favoris.')}</li>
    </ul>
    <Feedback error={action.error}/>
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={action.busy} onClick={close}>{t('Annuler')}</button>
      <button type="button" className="button button-danger" disabled={action.busy} onClick={() => void confirm()}>{action.busy ? t('Désactivation…') : t('Désactiver')}</button></div>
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
  return <Dialog title={t('Réactiver {name}\u00a0?', { name: person.name })} icon="people" initialFocus={cancel} restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <p className="dialog-subtitle"><bdi>{person.email}</bdi></p>
    {!data ? !failure && <p className="field-hint" role="status">{t('Lecture de ses accès…')}</p> : <ul className="admin-consequences" aria-label={t('Ce qui revient')}>
      <li>{t('Cette personne redevient simple membre de «\u00a0{name}\u00a0».', { name: organization.name })}</li>
      {data.rooms.length > 0 && <li>{plural(data.rooms.length, '{count} salon\u00a0:', '{count} salons\u00a0:', { count: data.rooms.length })}
        <ul className="admin-chosen">{data.rooms.map(({ name, role }, index) => <li key={index}><bdi>{name}</bdi> <small>{roomRoleLabels[role]}</small></li>)}</ul></li>}
      {data.owned > 0 && <li>{plural(data.owned, '{count} tableau dont elle est propriétaire, avec leur accès général.', '{count} tableaux dont elle est propriétaire, avec leur accès général.', { count: data.owned })}</li>}
      {data.archived > 0 && <li>{plural(data.archived, '{count} tableau archivé dont elle est propriétaire.', '{count} tableaux archivés dont elle est propriétaire.', { count: data.archived })}</li>}
      {data.boards > 0 && <li>{plural(data.boards, '{count} tableau partagé avec elle.', '{count} tableaux partagés avec elle.', { count: data.boards })}</li>}
      {data.missing > 0 && <li>{plural(data.missing, '{count} accès ne revient pas : le salon ou le tableau n’est plus disponible.', '{count} accès ne reviennent pas : les salons ou les tableaux ne sont plus disponibles.', { count: data.missing })}</li>}
    </ul>}
    <Feedback error={action.error || (failure?.message ?? '')} refresh={failure ? read : undefined}/>
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={action.busy} onClick={close}>{t('Annuler')}</button>
      <button type="button" className="button button-primary" disabled={action.busy || !data} onClick={() => void confirm()}>{action.busy ? t('Réactivation…') : t('Réactiver')}</button></div>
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
      () => finish(t('Demande de {name} refusée.', { name: person.name })))) refresh();
  }

  return <>
    <Feedback error={failure?.message ?? ''} refresh={refresh}/>
    <Feedback error={action.error}/>
    <p ref={summary} className="admin-summary" role="status" tabIndex={-1}>{notice && <>{notice} </>}{!people ? !failure && t('Chargement des personnes désactivées…')
      : !people.length ? t('Personne n’est désactivé dans cet espace.')
        : [plural(people.length, '{count} personne désactivée', '{count} personnes désactivées', { count: people.length }),
          ...(requests ? [plural(requests, '{count} demande de réactivation', '{count} demandes de réactivation', { count: requests })] : [])].join(', ')}</p>
    {!!people?.length && <ul className="admin-invites" aria-label={t('Personnes désactivées')}>{people.map(person => <li key={person.userId}>
      <div><strong><bdi>{person.name}</bdi></strong><span><bdi>{person.email}</bdi></span>
        <span>{rich('Désactivation le {date} par {name}', { date: <time dateTime={person.suspendedAt}>{day.format(new Date(person.suspendedAt))}</time>, name: <bdi>{person.suspendedBy}</bdi> })}
          {person.boards > 0 && ` · ${plural(person.boards, 'possède {count} tableau', 'possède {count} tableaux', { count: person.boards })}`}</span>
        {person.requestedAt && <span className="admin-request">{rich('Demande à revenir depuis le {date}', { date: <time dateTime={person.requestedAt}>{day.format(new Date(person.requestedAt))}</time> })}</span>}</div>
      <div className="admin-answers">
        {person.requestedAt && <button type="button" className="button button-secondary" aria-label={t('Refuser la demande de {name}', { name: person.name })} disabled={action.busy} onClick={() => void decline(person)}>{t('Refuser')}</button>}
        <button type="button" className="button button-primary" aria-label={t('Réactiver {name}', { name: person.name })} disabled={action.busy}
          onClick={event => { setNotice(''); setOpened({ userId: person.userId, trigger: event.currentTarget }); }}>{t('Réactiver')}</button></div>
    </li>)}</ul>}
    {opened && target && <ReactivateDialog person={target} organization={organization} accountId={accountId} restoreFocus={opened.trigger} refresh={refresh} close={() => setOpened(null)}
      reactivated={() => { changed(); finish(t('{name} a retrouvé l’accès à l’espace.', { name: target.name })); }}/>}
  </>;
}
