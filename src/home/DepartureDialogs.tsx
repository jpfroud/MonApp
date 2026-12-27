import { useUnsavedWriting } from '../unsaved-writing';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { accountRequest, Feedback, useAction } from '../admin/shared';
import { Dialog } from '../ui';
import type { Organization, Room, RoomRecord } from './home-data';
import { ApiError } from './workspace-api';
import { locale, plural, serverText, t } from '../i18n/text.ts';

const spacePath = (id: string) => `/api/spaces/${encodeURIComponent(id)}`;
type Common = { accountId: string; restoreFocus: HTMLElement | null; close: () => void };

/** Lecture rejouée après un refus : ce que la fenêtre annonce doit rester vrai au moment de confirmer. */
export function usePreview<T>(path: string, accountId: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    accountRequest(accountId)<T>(path, controller.signal).then(data => { if (!controller.signal.aborted) setState({ path, data }); })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setState({ path, error: failure instanceof ApiError ? failure.message : t('La réponse du serveur est indisponible.') });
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
  const writing = useUnsavedWriting('');
  return <Dialog writing={writing} title={described ? t('Nom et description du salon') : t('Renommer le salon')} icon="edit" initialFocus={name} restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <form className="stack-form" onInput={described ? writing.watch : undefined} onSubmit={event => {
      event.preventDefault();
      const next = name.current?.value.trim();
      const text = described ? description.current?.value.trim().replace(/\s+/gu, ' ') ?? '' : undefined;
      if (!next || (next === room.name && text === room.description)) { if (next) { writing.done(); close(); } return; }
      void action.run(signal => accountRequest(accountId)<{ space: RoomRecord }>(spacePath(room.id), signal, 'PATCH', { ...(next !== room.name && { name: next }), ...(text !== undefined && text !== room.description && { description: text }) }),
        ({ space }) => { writing.done(); renamed(space); close(); });
    }}>
      <label>{t('Nom du salon')}<input ref={name} readOnly={action.busy} required maxLength={120} defaultValue={room.name} autoComplete="off" onFocus={event => event.currentTarget.select()}/></label>
      {described && <label>{t('Description (facultative)')}<textarea ref={description} readOnly={action.busy} rows={3} maxLength={300} defaultValue={room.description}
        placeholder={t('À quoi sert ce salon ?')}/></label>}
      <Feedback error={action.error}/>
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={action.busy} onClick={() => { writing.done(); close(); }}>{t('Annuler')}</button>
        <button className="button button-primary" disabled={action.busy}>{action.busy ? t('Enregistrement…') : described ? t('Enregistrer') : t('Renommer')}</button></div>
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
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={busy} onClick={close}>{t('Annuler')}</button>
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
      { destinationSpaceId: destination || null, token }), () => removed(!filled ? t('Le salon «\u00a0{name}\u00a0» est supprimé.', { name: room.name })
      : target ? t('Le salon «\u00a0{name}\u00a0» est supprimé. Ses tableaux sont dans «\u00a0{target}\u00a0».', { name: room.name, target: target.name }) : t('Le salon «\u00a0{name}\u00a0» est supprimé. Ses tableaux restent à leurs propriétaires.', { name: room.name })));
    if (!done) impact.refresh();
  }

  return <Departure title={t('Supprimer «\u00a0{name}\u00a0»\u00a0?', { name: room.name })} busy={action.busy} command={t('Supprimer le salon')} working={t('Suppression…')} close={close} restoreFocus={restoreFocus}
    confirm={token && fits ? () => void remove() : undefined} error={<Feedback error={action.error || impact.error} refresh={impact.error ? impact.refresh : undefined}/>}>
    {!known ? !impact.error && <p className="field-hint" role="status">{t('Lecture du salon…')}</p> : <>
      <p className="dialog-subtitle">{!filled ? t('Ce salon est vide.') : t('Ce salon contient {content}. Aucun ne sera effacé.', { content: new Intl.ListFormat(locale).format([boards && plural(boards, '1 tableau', '{boards} tableaux', { boards }),
        archived && plural(archived, '1 tableau archivé', '{archived} tableaux archivés', { archived })].filter(item => typeof item === 'string')) })}
        {members > 0 && ` ${plural(members, 'Une personne en est membre.', '{members} personnes en sont membres.', { members })}`}</p>
      {filled && <div className="stack-form"><label>{t('Où vont ses tableaux ?')}<select value={destination ?? 'choose'} disabled={action.busy} onChange={event => setDestination(event.currentTarget.value)}>
        <option value="choose" disabled>{t('Choisir')}</option>
        {rooms.filter(item => item.organizationId === room.organizationId && item.id !== room.id).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        <option value="">{t('Sans salon, à leur propriétaire')}</option>
      </select></label></div>}
      {filled && token && <ul className="departure-list" aria-label={t('Ce qui change')}>
        {boards > 0 && <li>{t('{gained} l’accès à un tableau ; {lost}.', { gained: gained ? plural(gained, 'Une personne gagne', '{gained} personnes gagnent', { gained }) : t('Personne ne gagne'),
          lost: lost ? plural(lost, 'une personne le perd', '{lost} personnes le perdent', { lost }) : t('personne ne le perd') })}</li>}
        {promoted > 0 && <li>{plural(promoted, 'Une personne aura plus de droits sur un tableau.', '{promoted} personnes auront plus de droits sur un tableau.', { promoted })}</li>}
        {demoted > 0 && <li>{plural(demoted, 'Une personne aura moins de droits sur un tableau.', '{demoted} personnes auront moins de droits sur un tableau.', { demoted })}</li>}
        {boards > 0 && <li>{t('Les invitations en attente et les liens visiteurs de ces tableaux s’arrêtent. Leur accès général repasse à « Restreint ».')}</li>}
        {archived > 0 && <li>{t('Leur propriétaire peut toujours restaurer les tableaux archivés.')}</li>}
        {!fits && <li><strong>{t('«\u00a0{name}\u00a0» n’a pas assez de place. Choisissez un autre salon.', { name: target?.name ?? '' })}</strong></li>}
      </ul>}
    </>}
  </Departure>;
}

const LostNotes = ({ notes }: { notes: number }) => notes > 0 && <li>{plural(notes, 'Votre post-it privé non révélé sera effacé.', '{notes} post-it privés non révélés, écrits par vous, seront effacés.', { notes })}</li>;

type RoomMembership = { canLeave: boolean; reason?: string; reasonPhrase?: unknown; owned?: number; kept?: number; lost?: number; notes?: number; token?: string };

export function LeaveRoomDialog({ room, accountId, restoreFocus, close, left }: Common & { room: Room; left: () => void }) {
  const path = `${spacePath(room.id)}/membership`;
  const { data, error, refresh } = usePreview<RoomMembership>(path, accountId);
  const action = useAction();
  const leave = async () => { if (!await action.run(signal => accountRequest(accountId)(path, signal, 'DELETE', { token: data?.token }), left)) refresh(); };
  const { owned = 0, kept = 0, lost = 0, notes = 0 } = data ?? {};
  return <Departure title={t('Quitter «\u00a0{name}\u00a0»\u00a0?', { name: room.name })} busy={action.busy} command={t('Quitter le salon')} working={t('Départ…')} close={close} restoreFocus={restoreFocus}
    confirm={data?.canLeave ? () => void leave() : undefined} error={<Feedback error={action.error || error} refresh={error ? refresh : undefined}/>}>
    {!data ? !error && <p className="field-hint" role="status">{t('Lecture de vos accès…')}</p> : !data.canLeave ? <p className="dialog-subtitle" role="status">{serverText({ message: data.reason, phrase: data.reasonPhrase })}</p>
      : <ul className="departure-list" aria-label={t('Ce qui change')}>
        <li>{lost ? plural(lost, 'Vous n’aurez plus accès à 1 tableau de ce salon.', 'Vous n’aurez plus accès à {lost} tableaux de ce salon.', { lost }) : t('Vous ne perdez l’accès à aucun tableau.')}</li>
        {owned > 0 && <li>{plural(owned, 'Votre tableau y reste, et reste à vous. Les membres du salon continuent de le voir.', 'Vos {owned} tableaux y restent, et restent à vous. Les membres du salon continuent de les voir.', { owned })}</li>}
        {kept > 0 && <li>{plural(kept, 'Vous gardez 1 tableau partagé directement avec vous, avec les droits de ce partage.', 'Vous gardez {kept} tableaux partagés directement avec vous, avec les droits de ce partage.', { kept })}</li>}
        <LostNotes notes={notes}/>
        <li>{t('Pour revenir, demandez à la personne qui gère le salon.')}</li>
      </ul>}
  </Departure>;
}

type SpaceMembership = { canLeave: boolean; reason?: string; reasonPhrase?: unknown; token?: string; heir?: string; rooms?: string[]; notes?: number; transferred?: { name: string; archived?: true }[]; shared?: number };

export function LeaveOrganizationDialog({ organization, accountId, restoreFocus, close, left }: Common & { organization: Organization; left: () => void }) {
  const path = `/api/organizations/${encodeURIComponent(organization.id)}/membership`;
  const { data, error, refresh } = usePreview<SpaceMembership>(path, accountId);
  const action = useAction();
  const leave = async () => {
    if (!await action.run(signal => accountRequest(accountId)(path, AbortSignal.any([signal, AbortSignal.timeout(20_000)]), 'DELETE', { token: data?.token }), left)) refresh();
  };
  const { rooms = [], transferred = [], shared = 0, notes = 0, heir } = data ?? {};
  return <Departure title={t('Quitter «\u00a0{name}\u00a0»\u00a0?', { name: organization.name })} busy={action.busy} command={t('Quitter l’espace de travail')} working={t('Départ…')} close={close} restoreFocus={restoreFocus}
    confirm={data?.canLeave ? () => void leave() : undefined} error={<Feedback error={action.error || error} refresh={error ? refresh : undefined}/>}>
    {!data ? !error && <p className="field-hint" role="status">{t('Lecture de vos accès…')}</p> : !data.canLeave ? <p className="dialog-subtitle" role="status">{serverText({ message: data.reason, phrase: data.reasonPhrase })}</p> : <>
      <p className="dialog-subtitle">{t('Vous perdez tout de suite\u00a0:')}</p>
      <ul className="departure-list" aria-label={t('Ce que vous perdez')}>
        <li>{rooms.length ? plural(rooms.length, '1 salon\u00a0: {names}.', '{count} salons\u00a0: {names}.', { count: rooms.length, names: [...rooms].sort((a, b) => a.localeCompare(b, locale)).join(', ') }) : t('Aucun salon.')}</li>
        <li>{shared ? plural(shared, '1 tableau partagé avec vous.', '{shared} tableaux partagés avec vous.', { shared }) : t('Aucun tableau partagé avec vous.')}</li>
        {transferred.length > 0 && <li>{plural(transferred.length, 'Votre tableau, qui devient celui de {heir}\u00a0:', '{count} tableaux à vous, qui deviennent ceux de {heir}\u00a0:', { heir: heir ?? '', count: transferred.length })}
          <ul className="departure-boards" tabIndex={transferred.length > 5 ? 0 : undefined} aria-label={t('Tableaux transmis')}>{transferred.map((board, index) => <li key={index}>{board.name}{board.archived && t(' (archivé)')}</li>)}</ul>
          {t('Leurs invitations en attente, liens visiteurs et jetons de lecture s’arrêtent. Leur accès général repasse à « Restreint ».')}</li>}
        <LostNotes notes={notes}/>
      </ul>
      <p className="field-hint">{t('Vos tableaux personnels restent dans votre compte. Pour revenir, il faudra une nouvelle invitation.')}</p>
    </>}
  </Departure>;
}
