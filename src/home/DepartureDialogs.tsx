import { useEffect, useRef, useState, type ReactNode } from 'react';
import { accountRequest, Feedback, useAction } from '../admin/shared';
import { Dialog } from '../ui';
import type { Organization, Room, RoomRecord } from './home-data';
import { ApiError } from './workspace-api';

const spacePath = (id: string) => `/api/spaces/${encodeURIComponent(id)}`;
const count = (value: number, one: string, many: string) => value === 1 ? one : `${value} ${many}`;
type Common = { accountId: string; restoreFocus: HTMLElement | null; close: () => void };

/** Lecture rejouée après un refus : ce que la fenêtre annonce doit rester vrai au moment de confirmer. */
export function usePreview<T>(path: string, accountId: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    accountRequest(accountId)<T>(path, controller.signal).then(data => { if (!controller.signal.aborted) setState({ path, data }); })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setState({ path, error: failure instanceof ApiError ? failure.message : 'La réponse du serveur est indisponible.' });
      });
    return () => controller.abort();
  }, [path, accountId, attempt]);
  const current = state?.path === path ? state : null;
  return { data: current?.data, error: current?.error ?? '', refresh: () => setAttempt(value => value + 1) };
}

/** Nom et description ; seulement le nom quand le serveur ne garde pas de description. */
export function RenameRoomDialog({ room, accountId, restoreFocus, close, renamed }: Common & { room: Room; renamed: (room: RoomRecord) => void }) {
  const name = useRef<HTMLInputElement>(null);
  const description = useRef<HTMLTextAreaElement>(null);
  const described = room.description !== undefined;
  const action = useAction();
  return <Dialog title={described ? 'Nom et description du salon' : 'Renommer le salon'} icon="edit" initialFocus={name} restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <form className="stack-form" onSubmit={event => {
      event.preventDefault();
      const next = name.current?.value.trim();
      const text = described ? description.current?.value.trim().replace(/\s+/gu, ' ') ?? '' : undefined;
      if (!next || (next === room.name && text === room.description)) { if (next) close(); return; }
      void action.run(signal => accountRequest(accountId)<{ space: RoomRecord }>(spacePath(room.id), signal, 'PATCH', { ...(next !== room.name && { name: next }), ...(text !== undefined && text !== room.description && { description: text }) }),
        ({ space }) => { renamed(space); close(); });
    }}>
      <label>Nom du salon<input ref={name} required maxLength={120} defaultValue={room.name} autoComplete="off" onFocus={event => event.currentTarget.select()}/></label>
      {described && <label>Description (facultative)<textarea ref={description} rows={3} maxLength={300} defaultValue={room.description}
        placeholder="À quoi sert ce salon ?"/></label>}
      <Feedback error={action.error}/>
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={action.busy} onClick={close}>Annuler</button>
        <button className="button button-primary" disabled={action.busy}>{action.busy ? 'Enregistrement…' : described ? 'Enregistrer' : 'Renommer'}</button></div>
    </form>
  </Dialog>;
}

function Departure({ title, busy, error, command, working, confirm, close, restoreFocus, children }: {
  title: string; busy: boolean; error: ReactNode; command: string; working: string; confirm?: () => void; close: () => void; restoreFocus: HTMLElement | null; children: ReactNode;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  return <Dialog title={title} icon="people" initialFocus={cancel} restoreFocus={restoreFocus} dismissible={!busy} onClose={close}>
    {children}
    {error}
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={busy} onClick={close}>Annuler</button>
      <button type="button" className="button button-danger" disabled={busy || !confirm} onClick={confirm}>{busy ? working : command}</button></div>
  </Dialog>;
}

type Removal = { boards: number; archived: number; members: number; token?: string; gained?: number; lost?: number; promoted?: number; demoted?: number; fits?: boolean };

/** Un salon se supprime, jamais ses tableaux : la fenêtre demande où ils vont. */
export function RemoveRoomDialog({ room, rooms, accountId, restoreFocus, close, removed }: Common & { room: Room; rooms: readonly Room[]; removed: (message: string) => void }) {
  /** `undefined` : pas encore choisi ; vide : sans salon. */
  const [destination, setDestination] = useState<string>();
  const impact = usePreview<Removal>(`${spacePath(room.id)}/removal${destination === undefined ? '' : `?destination=${encodeURIComponent(destination)}`}`, accountId);
  const action = useAction();
  // Les nombres restent affichés pendant la lecture d’un autre choix.
  const latest = useRef<Removal>(undefined);
  if (impact.data) latest.current = impact.data;
  const { boards = 0, archived = 0, members = 0 } = latest.current ?? {};
  const known = Boolean(latest.current);
  const token = impact.data?.token;
  const filled = boards + archived > 0;
  const target = rooms.find(item => item.id === destination);
  const { gained = 0, lost = 0, promoted = 0, demoted = 0, fits = true } = impact.data ?? {};

  async function remove() {
    if (!token) return;
    const done = await action.run(signal => accountRequest(accountId)(spacePath(room.id), AbortSignal.any([signal, AbortSignal.timeout(20_000)]), 'DELETE',
      { destinationSpaceId: destination || null, token }), () => removed(!filled ? `Le salon « ${room.name} » est supprimé.`
      : target ? `Le salon « ${room.name} » est supprimé. Ses tableaux sont dans « ${target.name} ».` : `Le salon « ${room.name} » est supprimé. Ses tableaux restent à leurs propriétaires.`));
    if (!done) impact.refresh();
  }

  return <Departure title={`Supprimer « ${room.name} »\u00a0?`} busy={action.busy} command="Supprimer le salon" working="Suppression…" close={close} restoreFocus={restoreFocus}
    confirm={token && fits ? () => void remove() : undefined} error={<Feedback error={action.error || impact.error} refresh={impact.error ? impact.refresh : undefined}/>}>
    {!known ? !impact.error && <p className="field-hint" role="status">Lecture du salon…</p> : <>
      <p className="dialog-subtitle">{!filled ? 'Ce salon est vide.' : `Ce salon contient ${[boards && count(boards, '1 tableau', 'tableaux'),
        archived && count(archived, '1 tableau archivé', 'tableaux archivés')].filter(Boolean).join(' et ')}. Aucun ne sera effacé.`}
        {members > 0 && ` ${count(members, 'Une personne en est membre.', 'personnes en sont membres.')}`}</p>
      {filled && <div className="stack-form"><label>Où vont ses tableaux ?<select value={destination ?? 'choose'} disabled={action.busy} onChange={event => setDestination(event.currentTarget.value)}>
        <option value="choose" disabled>Choisir</option>
        {rooms.filter(item => item.organizationId === room.organizationId && item.id !== room.id).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        <option value="">Sans salon, à leur propriétaire</option>
      </select></label></div>}
      {filled && token && <ul className="departure-list" aria-label="Ce qui change">
        {boards > 0 && <li>{gained ? count(gained, 'Une personne gagne', 'personnes gagnent') : 'Personne ne gagne'} l’accès à un tableau ; {lost ? count(lost, 'une personne le perd', 'personnes le perdent') : 'personne ne le perd'}.</li>}
        {promoted > 0 && <li>{count(promoted, 'Une personne aura', 'personnes auront')} plus de droits sur un tableau.</li>}
        {demoted > 0 && <li>{count(demoted, 'Une personne aura', 'personnes auront')} moins de droits sur un tableau.</li>}
        {boards > 0 && <li>Les invitations en attente et les liens visiteurs de ces tableaux s’arrêtent. Leur accès général repasse à « Restreint ».</li>}
        {archived > 0 && <li>Leur propriétaire peut toujours restaurer les tableaux archivés.</li>}
        {!fits && <li><strong>« {target?.name} » n’a pas assez de place. Choisissez un autre salon.</strong></li>}
      </ul>}
    </>}
  </Departure>;
}

const LostNotes = ({ notes }: { notes: number }) => notes > 0 && <li>{count(notes, 'Votre note privée non révélée sera effacée', 'notes privées non révélées, écrites par vous, seront effacées')}.</li>;

type RoomMembership = { canLeave: boolean; reason?: string; owned?: number; kept?: number; lost?: number; notes?: number; token?: string };

export function LeaveRoomDialog({ room, accountId, restoreFocus, close, left }: Common & { room: Room; left: () => void }) {
  const path = `${spacePath(room.id)}/membership`;
  const { data, error, refresh } = usePreview<RoomMembership>(path, accountId);
  const action = useAction();
  const leave = async () => { if (!await action.run(signal => accountRequest(accountId)(path, signal, 'DELETE', { token: data?.token }), left)) refresh(); };
  const { owned = 0, kept = 0, lost = 0, notes = 0 } = data ?? {};
  return <Departure title={`Quitter « ${room.name} »\u00a0?`} busy={action.busy} command="Quitter le salon" working="Départ…" close={close} restoreFocus={restoreFocus}
    confirm={data?.canLeave ? () => void leave() : undefined} error={<Feedback error={action.error || error} refresh={error ? refresh : undefined}/>}>
    {!data ? !error && <p className="field-hint" role="status">Lecture de vos accès…</p> : !data.canLeave ? <p className="dialog-subtitle" role="status">{data.reason}</p>
      : <ul className="departure-list" aria-label="Ce qui change">
        <li>{lost ? `Vous n’aurez plus accès à ${count(lost, '1 tableau', 'tableaux')} de ce salon.` : 'Vous ne perdez l’accès à aucun tableau.'}</li>
        {owned > 0 && <li>{owned === 1 ? 'Votre tableau y reste, et reste à vous.' : `Vos ${owned} tableaux y restent, et restent à vous.`} Les membres du salon continuent de {owned === 1 ? 'le' : 'les'} voir.</li>}
        {kept > 0 && <li>Vous gardez {count(kept, '1 tableau partagé', 'tableaux partagés')} directement avec vous, avec les droits de ce partage.</li>}
        <LostNotes notes={notes}/>
        <li>Pour revenir, demandez à la personne qui gère le salon.</li>
      </ul>}
  </Departure>;
}

type SpaceMembership = { canLeave: boolean; reason?: string; token?: string; heir?: string; rooms?: string[]; notes?: number; transferred?: { name: string; archived?: true }[]; shared?: number };

export function LeaveOrganizationDialog({ organization, accountId, restoreFocus, close, left }: Common & { organization: Organization; left: () => void }) {
  const path = `/api/organizations/${encodeURIComponent(organization.id)}/membership`;
  const { data, error, refresh } = usePreview<SpaceMembership>(path, accountId);
  const action = useAction();
  const leave = async () => {
    if (!await action.run(signal => accountRequest(accountId)(path, AbortSignal.any([signal, AbortSignal.timeout(20_000)]), 'DELETE', { token: data?.token }), left)) refresh();
  };
  const { rooms = [], transferred = [], shared = 0, notes = 0, heir } = data ?? {};
  return <Departure title={`Quitter « ${organization.name} »\u00a0?`} busy={action.busy} command="Quitter l’espace de travail" working="Départ…" close={close} restoreFocus={restoreFocus}
    confirm={data?.canLeave ? () => void leave() : undefined} error={<Feedback error={action.error || error} refresh={error ? refresh : undefined}/>}>
    {!data ? !error && <p className="field-hint" role="status">Lecture de vos accès…</p> : !data.canLeave ? <p className="dialog-subtitle" role="status">{data.reason}</p> : <>
      <p className="dialog-subtitle">Vous perdez tout de suite&nbsp;:</p>
      <ul className="departure-list" aria-label="Ce que vous perdez">
        <li>{rooms.length ? `${count(rooms.length, '1 salon', 'salons')}\u00a0: ${[...rooms].sort((a, b) => a.localeCompare(b, 'fr')).join(', ')}.` : 'Aucun salon.'}</li>
        <li>{shared ? `${count(shared, '1 tableau partagé', 'tableaux partagés')} avec vous.` : 'Aucun tableau partagé avec vous.'}</li>
        {transferred.length > 0 && <li>{count(transferred.length, 'Votre tableau, qui devient celui', 'tableaux à vous, qui deviennent ceux')} de {heir}&nbsp;:
          <ul className="departure-boards" tabIndex={transferred.length > 5 ? 0 : undefined} aria-label="Tableaux transmis">{transferred.map((board, index) => <li key={index}>{board.name}{board.archived && ' (archivé)'}</li>)}</ul>
          Leurs invitations en attente, liens visiteurs et jetons de lecture s’arrêtent. Leur accès général repasse à « Restreint ».</li>}
        <LostNotes notes={notes}/>
      </ul>
      <p className="field-hint">Vos tableaux personnels restent dans votre compte. Pour revenir, il faudra une nouvelle invitation.</p>
    </>}
  </Departure>;
}
