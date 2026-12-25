import { useCallback, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { getApiError, type Role } from './model';
import './board-group-grants.css';
import { locale, plural, t } from './i18n/text.ts';

const scopes = {
  board: { collection: 'boards', heading: t('Accès par groupe'), target: t('ce tableau'), limitCode: 'board_group_limit' },
  space: { collection: 'spaces', heading: t('Accès au salon par groupe'), target: t('ce salon'), limitCode: 'space_group_limit' },
} as const;

interface ScopedProps {
  scope: keyof typeof scopes;
  id: string;
  accountId: string;
}

type GroupRole = Exclude<Role, 'owner'>;
type Group = { id: string; displayName: string; memberCount: number };
type Grant = Group & { role: GroupRole; readOnly?: true };
type GroupAccess = { canAdd: boolean; groups: Group[]; grants: Grant[] };
type Change = { groupId: string; role: GroupRole | null; expectedRole: GroupRole | null };
type Feedback = { kind: 'error' | 'status'; text: string };

const roleLabels = { viewer: t('Lecteur'), commenter: t('Commentateur'), editor: t('Éditeur') } satisfies Record<GroupRole, string>;
const roleOptions = Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>);
const countFormat = new Intl.NumberFormat(locale);
const readFailure = t('Impossible de charger les accès par groupe.');
const writeFailure = t('Impossible d’enregistrer l’accès par groupe. Actualisez les accès avant de réessayer.');
const conflictNotice = t('Les accès ont changé entre-temps. Relisez les rôles avant de réessayer.');

function readGroup(value: unknown): Group {
  if (!value || typeof value !== 'object') throw new Error(readFailure);
  const { id, displayName, memberCount } = value as Partial<Group>;
  if (typeof id !== 'string' || typeof displayName !== 'string' || typeof memberCount !== 'number' ||
    !Number.isSafeInteger(memberCount) || memberCount < 0) throw new Error(readFailure);
  return { id, displayName, memberCount };
}

function readAccess(value: unknown): GroupAccess {
  if (!value || typeof value !== 'object') throw new Error(readFailure);
  const { canAdd, groups, grants } = value as Partial<GroupAccess>;
  if (typeof canAdd !== 'boolean' || !Array.isArray(groups) || !Array.isArray(grants)) throw new Error(readFailure);
  return {
    canAdd,
    groups: groups.map(readGroup),
    grants: grants.map((entry: unknown) => {
      const group = readGroup(entry);
      const { role, readOnly } = entry as Partial<Grant>;
      if (role !== 'viewer' && role !== 'commenter' && role !== 'editor') throw new Error(readFailure);
      return { ...group, role, ...(readOnly === true && { readOnly }) };
    }),
  };
}

function memberCount(group: Group) {
  return plural(group.memberCount, '{count} membre de l’annuaire', '{count} membres de l’annuaire', { count: countFormat.format(group.memberCount) });
}

function GrantRow({ grant, canEdit, disabled, save, confirmRemoval }: {
  grant: Grant;
  canEdit: boolean;
  disabled: boolean;
  save: (change: Change) => void;
  confirmRemoval: (grant: Grant, opener: HTMLButtonElement) => void;
}) {
  const [role, setRole] = useState(grant.role);
  return <li className="board-group-grant">
    <div className="board-group-grant-identity">
      <strong>{grant.displayName}</strong>
      <span>{memberCount(grant)} · {roleLabels[grant.role]}</span>
    </div>
    <div className="board-group-grant-actions">
      {canEdit && <>
        <select aria-label={t('Rôle de {displayName}', { displayName: grant.displayName })} value={role}
          disabled={disabled} onChange={event => setRole(event.target.value as GroupRole)}>
          {roleOptions}
        </select>
        <button type="button" className="button button-secondary" disabled={disabled || role === grant.role}
          aria-label={t('Enregistrer le rôle de {displayName}', { displayName: grant.displayName })}
          onClick={() => save({ groupId: grant.id, role, expectedRole: grant.role })}>{t('Enregistrer')}</button>
      </>}
      <button type="button" className="button button-secondary" disabled={disabled}
        aria-label={t('Retirer l’accès du groupe {displayName}', { displayName: grant.displayName })}
        onClick={event => confirmRemoval(grant, event.currentTarget)}>{t('Retirer')}</button>
    </div>
  </li>;
}

function AddGroup({ groups, disabled, save }: {
  groups: Group[];
  disabled: boolean;
  save: (change: Change) => void;
}) {
  const [groupId, setGroupId] = useState('');
  const [role, setRole] = useState<GroupRole>('viewer');
  const selectedId = groups.some(group => group.id === groupId) ? groupId : '';
  return <form className="board-group-grants-add" onSubmit={event => {
    event.preventDefault();
    if (!disabled && selectedId) save({ groupId: selectedId, role, expectedRole: null });
  }}>
    <label>{t('Groupe d’annuaire')}
      <select required value={selectedId} onChange={event => setGroupId(event.target.value)} disabled={disabled}>
        <option value="" disabled>{t('Choisir un groupe')}</option>
        {groups.map(group => <option value={group.id} key={group.id}>{group.displayName} ({memberCount(group)})</option>)}
      </select>
    </label>
    <label>{t('Rôle du nouveau groupe')}
      <select value={role} onChange={event => setRole(event.target.value as GroupRole)} disabled={disabled}>
        {roleOptions}
      </select>
    </label>
    <button className="button button-primary" type="submit" disabled={disabled || !selectedId}>{t('Ajouter le groupe')}</button>
  </form>;
}

function GroupGrantsContent({ scope, id, accountId, titleId, title }: ScopedProps & {
  titleId: string;
  title: RefObject<HTMLElement | null>;
}) {
  const { collection, target, limitCode } = scopes[scope];
  const path = `/api/${collection}/${encodeURIComponent(id)}/group-grants`;
  const active = useRef<AbortController | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const cancelButton = useRef<HTMLButtonElement | null>(null);
  const confirmationId = useId();
  const [access, setAccess] = useState<GroupAccess | null>(null);
  const [pending, setPending] = useState<'loading' | 'saving' | null>('loading');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [confirmation, setConfirmation] = useState<Grant | null>(null);

  const perform = useCallback(async (change?: Change) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const isCurrent = () => active.current === controller && !controller.signal.aborted;
    const request = (update?: Change) => {
      const headers = new Headers({ 'X-Canevif-Account': accountId });
      if (update) headers.set('Content-Type', 'application/json');
      return fetch(update ? `${path}/${encodeURIComponent(update.groupId)}` : path, {
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers,
        method: update ? 'PUT' : 'GET',
        body: update ? JSON.stringify({ role: update.role, expectedRole: update.expectedRole }) : undefined,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
      });
    };
    setPending(change ? 'saving' : 'loading');
    setFeedback(null);
    setConfirmation(null);
    opener.current = null;
    let conflict = false;

    try {
      let response = await request(change);
      if (!isCurrent()) return;
      if (change && response.status === 409) {
        const failure = await response.json().catch(() => null);
        if (!isCurrent()) return;
        if (failure?.code === limitCode) {
          setFeedback({ kind: 'error', text: getApiError(failure, writeFailure) });
          return;
        }
        conflict = true;
        setAccess(null);
        setPending('loading');
        response = await request();
      }
      if (!response.ok) {
        const fallback = change && !conflict ? writeFailure : readFailure;
        throw new Error(getApiError(await response.json().catch(() => null), fallback));
      }
      const updated = readAccess(await response.json());
      if (!isCurrent()) return;
      setAccess(updated);
      if (conflict) setFeedback({ kind: 'status', text: conflictNotice });
      else if (change) {
        setFeedback({ kind: 'status', text: change.role ? t('Accès par groupe enregistré.') : t('Accès du groupe retiré.') });
      }
    } catch (error) {
      if (!isCurrent()) return;
      setAccess(null);
      const fallback = change && !conflict ? writeFailure : readFailure;
      const text = error instanceof Error && error.name === 'Error' ? error.message : fallback;
      setFeedback({ kind: 'error', text: conflict ? `${conflictNotice} ${text}` : text });
    } finally {
      if (isCurrent()) {
        active.current = null;
        setPending(null);
      }
    }
  }, [accountId, limitCode, path]);

  useLayoutEffect(() => {
    void perform();
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [perform]);

  useLayoutEffect(() => {
    if (confirmation) cancelButton.current?.focus();
    else if (opener.current) {
      opener.current.focus();
      opener.current = null;
    }
  }, [confirmation]);

  function save(change: Change) {
    if (active.current) return;
    title.current?.focus();
    void perform(change);
  }

  const disabled = pending !== null || confirmation !== null;
  return <section className="board-group-grants-body" aria-labelledby={titleId}>
    {pending && <p className="board-group-grants-message" role="status">
      {pending === 'loading' ? t('Chargement des accès par groupe…') : t('Enregistrement de l’accès par groupe…')}
    </p>}
    {feedback && <p className={feedback.kind === 'error' ? 'form-error' : 'board-group-grants-message'}
      role={feedback.kind === 'error' ? 'alert' : 'status'}>{feedback.text}</p>}
    {!access && !pending && <button type="button" className="button button-secondary" onClick={() => {
      title.current?.focus();
      void perform();
    }}>{t('Réessayer')}</button>}
    {access && <>
      {access.grants.length ? <ul className="board-group-grants-list" role="list" aria-label={t('Groupes ayant accès')} tabIndex={0}>
        {access.grants.map(grant => <GrantRow key={JSON.stringify([grant.id, grant.role])} grant={grant}
          canEdit={access.canAdd && !grant.readOnly} disabled={disabled} save={save} confirmRemoval={(item, button) => {
            opener.current = button;
            setConfirmation(item);
          }}/>)}
      </ul> : <p className="board-group-grants-message">{t('Aucun groupe n’a accès à {target}.', { target })}</p>}
      {confirmation && <div className="revoke-prompt" role="group" aria-labelledby={confirmationId}>
        <p id={confirmationId}>{t('Retirer l’accès du groupe « {displayName} » à {target} ?', { displayName: confirmation.displayName, target })}</p>
        <div className="board-group-grant-actions">
          <button type="button" className="button button-secondary" ref={cancelButton} onClick={() => setConfirmation(null)}>{t('Annuler')}</button>
          <button type="button" className="button button-danger"
            onClick={() => save({ groupId: confirmation.id, role: null, expectedRole: confirmation.role })}>{t('Confirmer le retrait')}</button>
        </div>
      </div>}
      {access.canAdd && access.groups.length > 0 && <AddGroup groups={access.groups} disabled={disabled} save={save}/>}
      <button className="text-button" type="button" disabled={disabled} onClick={() => {
        title.current?.focus();
        void perform();
      }}>{t('Actualiser les accès')}</button>
    </>}
  </section>;
}

function ScopedGroupGrants(props: ScopedProps) {
  const titleId = useId();
  const title = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return <details className="board-group-grants" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary id={titleId} ref={title}>{scopes[props.scope].heading}</summary>
    {open && <GroupGrantsContent {...props} titleId={titleId} title={title}/>}
  </details>;
}

export default function BoardGroupGrants({ boardId, accountId }: { boardId: string; accountId: string }) {
  return <ScopedGroupGrants scope="board" id={boardId} accountId={accountId} key={JSON.stringify(['board', boardId, accountId])}/>;
}

export function SpaceGroupGrants({ spaceId, accountId }: { spaceId: string; accountId: string }) {
  return <ScopedGroupGrants scope="space" id={spaceId} accountId={accountId} key={JSON.stringify(['space', spaceId, accountId])}/>;
}
