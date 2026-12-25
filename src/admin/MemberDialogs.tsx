import { useRef, useState, type FormEvent } from 'react';
import { usePreview } from '../home/DepartureDialogs';
import { roomRoleLabels, type Organization, type Room, type RoomRole } from '../home/home-data';
import { ApiError, organizationsPath, request } from '../home/workspace-api';
import { Dialog } from '../ui';
import { useHeldAddress } from './admin-place';
import type { AdminMember } from './AdminMembers';
import { accountRequest, Feedback, useAction } from './shared';
import { locale, plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';


/** Les rôles d’une personne dans chaque salon, enregistrés ensemble. */
export function RoomAccessDialog({ member, rooms, roomError, refreshRooms, accountId, restoreFocus, refresh, saved, close }: {
  member: AdminMember; rooms: readonly Room[] | null; roomError: string; refreshRooms: () => void; accountId: string; restoreFocus: HTMLElement;
  refresh: () => void; saved: () => void; close: () => void;
}) {
  const action = useAction();
  useHeldAddress(action.busy);
  const [draft, setDraft] = useState<Record<string, RoomRole | ''>>({});
  const access = new Map(member.rooms?.map(room => [room.id, room]));
  const current = (id: string) => access.get(id)?.direct ?? '';
  const chosen = (id: string) => draft[id] ?? current(id);
  const changes = rooms?.filter(({ id }) => chosen(id) !== current(id)) ?? [];

  async function save(event: FormEvent) {
    event.preventDefault();
    const done = await action.run(async signal => {
      for (const { id, name } of changes) {
        const role = chosen(id);
        try {
          await request(`/api/spaces/${encodeURIComponent(id)}/members/${encodeURIComponent(member.userId)}`, signal, role ? 'PUT' : 'DELETE',
            { ...(role && { role }), expectedRole: access.get(id)?.direct ?? null }, { 'X-Canevif-Account': accountId });
        } catch (failure) {
          throw failure instanceof ApiError ? new ApiError(failure.status, t('Salon «\u00a0{name}\u00a0»\u00a0: {message}', { name, message: failure.message }), failure.code) : failure;
        }
      }
    }, () => { saved(); close(); });
    // Après un refus au milieu, la relecture montre ce qui est déjà enregistré et garde le reste à enregistrer.
    refresh();
    return done;
  }

  return <Dialog title={t('Accès de {name}', { name: member.name })} icon="people" restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <form className="stack-form" onSubmit={event => void save(event)}>
      <p className="dialog-subtitle"><bdi>{member.email}</bdi><br/>{t('Dans un salon, le rôle s’applique à tous ses tableaux.')}</p>
      {!rooms ? <p className="field-hint" role="status">{t('Chargement des salons…')}</p>
        : !rooms.length ? roomError ? <Feedback error={t('Les salons n’ont pas pu être chargés.')} refresh={refreshRooms}/>
          : <p className="field-hint">{t('Cet espace n’a pas encore de salon.')}</p>
          : <ul className="admin-access">{rooms.map(({ id, name }) => {
            const granted = access.get(id);
            return <li key={id}><label><span>{name}</span><select value={chosen(id)} disabled={action.busy}
              onChange={event => { const role = event.currentTarget.value as RoomRole | ''; setDraft(values => ({ ...values, [id]: role })); }}>
              <option value="">{t('Aucun accès')}</option>
              {Object.entries(roomRoleLabels).map(([role, label]) => <option key={role} value={role}>{label}</option>)}</select></label>
              {granted && granted.role !== granted.direct && <small>{t('{role} par un groupe d’annuaire, en plus de ce choix.', { role: roomRoleLabels[granted.role] })}</small>}</li>;
          })}</ul>}
      <Feedback error={action.error}/>
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={action.busy} onClick={close}>{t('Annuler')}</button>
        <button className="button button-primary" disabled={action.busy || !changes.length}>{action.busy ? t('Enregistrement…') : t('Enregistrer les accès')}</button></div>
    </form>
  </Dialog>;
}

type Handover = { active: number; archived: number; prepared: number; token: string; wholeToken?: string };

/** Retrait d’une personne : ce que deviennent ses accès, et qui reçoit ses tableaux. Des nombres seulement, jamais un titre. */
export function RemoveMemberDialog({ member, members, organization, accountId, restoreFocus, refresh, removed, close }: {
  member: AdminMember; members: readonly AdminMember[]; organization: Organization; accountId: string; restoreFocus: HTMLElement;
  refresh: () => void; removed: () => void; close: () => void;
}) {
  const action = useAction();
  useHeldAddress(action.busy);
  const cancel = useRef<HTMLButtonElement>(null);
  // Un administrateur ne reçoit pas lui-même les tableaux : le propriétaire de l’espace est proposé d’abord.
  const mayInherit = organization.role === 'owner';
  const [heirId, setHeirId] = useState(() => mayInherit ? accountId : members.find(({ role }) => role === 'owner')?.userId ?? '');
  const path = `${organizationsPath}/${encodeURIComponent(organization.id)}/members/${encodeURIComponent(member.userId)}`;
  const preview = usePreview<Handover>(`${path}?heir=${encodeURIComponent(heirId)}`, accountId);
  // Les nombres restent affichés pendant la lecture d’un autre choix.
  const latest = useRef<Handover>(undefined);
  if (preview.data) latest.current = preview.data;
  const { active = 0, archived = 0, prepared = 0 } = latest.current ?? {};
  const known = Boolean(latest.current);
  // Ses tableaux ont changé entre l’aperçu et la confirmation : la suivante vaut pour tout ce qu’il possède à cet instant.
  const [moving, setMoving] = useState(false);
  const whole = moving && Boolean(preview.data?.wholeToken);
  const token = whole ? preview.data?.wholeToken : preview.data?.token;
  const owned = active + archived;
  const heirs = members.filter(({ userId, suspended, role }) => role !== 'guest' && userId !== member.userId && userId !== accountId && !suspended)
    .sort((a, b) => a.name.localeCompare(b.name, locale));
  const boards = new Intl.ListFormat(locale).format([
    ...(active ? [plural(active, '1 tableau', '{count} tableaux', { count: active })] : []),
    ...(archived ? [plural(archived, '1 tableau archivé', '{count} tableaux archivés', { count: archived })] : []),
  ]);
  const mine = heirId === accountId;

  async function remove() {
    if (!token) return;
    const done = await action.run(async signal => {
      try {
        return await accountRequest(accountId)(path, AbortSignal.any([signal, AbortSignal.timeout(20_000)]), 'DELETE', { heirId, token, ...(whole && { whole }) });
      } catch (failure) {
        if (failure instanceof ApiError && failure.code === 'departure_changed') setMoving(true);
        throw failure;
      }
    }, removed);
    if (!done) { refresh(); preview.refresh(); }
  }

  return <Dialog title={t('Retirer {name} de l’espace\u00a0?', { name: member.name })} icon="people" initialFocus={cancel} restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <p className="dialog-subtitle"><bdi>{member.email}</bdi></p>
    {!known ? !preview.error && <p className="field-hint" role="status">{t('Lecture de ses tableaux…')}</p> : <>
      {owned > 0 && <div className="stack-form">
        <p>{rich('{name} possède {boards} dans « {space} ». Aucun ne sera effacé.', { name: <bdi>{member.name}</bdi>, boards, space: organization.name })}</p>
        <label>{t('Qui reçoit ses tableaux ?')}<select value={heirId} disabled={action.busy} onChange={event => setHeirId(event.currentTarget.value)}>
          {mayInherit && <option value={accountId}>{t('Moi')}</option>}
          {heirs.map(({ userId, name, email }) => <option key={userId} value={userId}>{name} · {email}</option>)}
        </select></label>
      </div>}
      <ul className="admin-consequences" aria-label={t('Ce qui change')}>
        {owned > 0 && <>
          <li>{mine ? archived > 0 ? plural(owned, 'Vous en devenez propriétaire et pourrez l’ouvrir, ou restaurer les archives.', 'Vous en devenez propriétaire et pourrez les ouvrir, ou restaurer les archives.')
            : plural(owned, 'Vous en devenez propriétaire et pourrez l’ouvrir.', 'Vous en devenez propriétaire et pourrez les ouvrir.')
            : archived > 0 ? plural(owned, 'La personne choisie en devient propriétaire et pourra l’ouvrir, ou restaurer les archives.', 'La personne choisie en devient propriétaire et pourra les ouvrir, ou restaurer les archives.')
              : plural(owned, 'La personne choisie en devient propriétaire et pourra l’ouvrir.', 'La personne choisie en devient propriétaire et pourra les ouvrir.')}</li>
          <li>{plural(owned, 'Ses invitations en attente, liens visiteurs et jetons de lecture s’arrêtent. L’accès général repasse à « Restreint ».', 'Leurs invitations en attente, liens visiteurs et jetons de lecture s’arrêtent. L’accès général repasse à « Restreint ».')}</li>
        </>}
        {whole && <li>{t('Si ses tableaux changent encore, tous ceux que cette personne possède au moment du retrait seront transmis, et les notes privées non révélées effacées.')}</li>}
        {prepared > 0 && <li>{plural(prepared, 'Les notes préparées en privé dans un tableau seront effacées.', 'Les notes préparées en privé dans {count} tableaux seront effacées.', { count: prepared })}</li>}
        {!whole && <li>{t('S’il lui reste des notes privées non révélées, elles seront effacées.')}</li>}
        <li>{t('Les accès de cette personne à « {name} » s’arrêtent tout de suite.', { name: organization.name })}</li>
        <li>{t('Ce que cette personne a ajouté dans les tableaux partagés y reste.')}</li>
        <li>{t('Ses tableaux personnels restent dans son compte.')}</li>
        <li>{t('Pour revenir, il lui faudra un lien d’invitation. Ceux que cette personne avait créés s’arrêtent ; celui d’une autre personne suffit encore, l’onglet « Invitations » permet de le révoquer.')}</li>
      </ul>
    </>}
    <Feedback error={action.error || preview.error} refresh={preview.error ? preview.refresh : undefined}/>
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={action.busy} onClick={close}>{t('Annuler')}</button>
      <button type="button" className="button button-danger" disabled={action.busy || !token} onClick={() => void remove()}>
        {action.busy ? t('Retrait…') : owned ? t('Retirer et transmettre') : t('Retirer de l’espace')}</button></div>
  </Dialog>;
}
