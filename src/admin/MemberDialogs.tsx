import { useRef, useState, type FormEvent } from 'react';
import { usePreview } from '../home/DepartureDialogs';
import { roomRoleLabels, type Organization, type Room, type RoomRole } from '../home/home-data';
import { ApiError, organizationsPath, request } from '../home/workspace-api';
import { Dialog } from '../ui';
import { useHeldAddress } from './admin-place';
import type { AdminMember } from './AdminMembers';
import { accountRequest, Feedback, useAction } from './shared';

const count = (total: number, one: string, many: string) => total === 1 ? one : `${total} ${many}`;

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
            { ...(role && { role }), expectedRole: access.get(id)?.direct ?? null }, { 'X-MonApp-Account': accountId });
        } catch (failure) {
          throw failure instanceof ApiError ? new ApiError(failure.status, `Salon «\u00a0${name}\u00a0»\u00a0: ${failure.message}`, failure.code) : failure;
        }
      }
    }, () => { saved(); close(); });
    // Après un refus au milieu, la relecture montre ce qui est déjà enregistré et garde le reste à enregistrer.
    refresh();
    return done;
  }

  return <Dialog title={`Accès de ${member.name}`} icon="people" restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <form className="stack-form" onSubmit={event => void save(event)}>
      <p className="dialog-subtitle"><bdi>{member.email}</bdi><br/>Dans un salon, le rôle s’applique à tous ses tableaux.</p>
      {!rooms ? <p className="field-hint" role="status">Chargement des salons…</p>
        : !rooms.length ? roomError ? <Feedback error="Les salons n’ont pas pu être chargés." refresh={refreshRooms}/>
          : <p className="field-hint">Cet espace n’a pas encore de salon.</p>
          : <ul className="admin-access">{rooms.map(({ id, name }) => {
            const granted = access.get(id);
            return <li key={id}><label><span>{name}</span><select value={chosen(id)} disabled={action.busy}
              onChange={event => { const role = event.currentTarget.value as RoomRole | ''; setDraft(values => ({ ...values, [id]: role })); }}>
              <option value="">Aucun accès</option>
              {Object.entries(roomRoleLabels).map(([role, label]) => <option key={role} value={role}>{label}</option>)}</select></label>
              {granted && granted.role !== granted.direct && <small>{roomRoleLabels[granted.role]} par un groupe d’annuaire, en plus de ce choix.</small>}</li>;
          })}</ul>}
      <Feedback error={action.error}/>
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={action.busy} onClick={close}>Annuler</button>
        <button className="button button-primary" disabled={action.busy || !changes.length}>{action.busy ? 'Enregistrement…' : 'Enregistrer les accès'}</button></div>
    </form>
  </Dialog>;
}

type Handover = { active: number; archived: number; prepared: number; notes: number; token: string; wholeToken?: string };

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
  const { active = 0, archived = 0, prepared = 0, notes = 0 } = latest.current ?? {};
  const known = Boolean(latest.current);
  // Ses tableaux ont changé entre l’aperçu et la confirmation : la suivante vaut pour tout ce qu’il possède à cet instant.
  const [moving, setMoving] = useState(false);
  const whole = moving && Boolean(preview.data?.wholeToken);
  const token = whole ? preview.data?.wholeToken : preview.data?.token;
  const owned = active + archived;
  const heirs = members.filter(({ userId, suspended, role }) => role !== 'guest' && userId !== member.userId && userId !== accountId && !suspended)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const boards = [active && count(active, '1 tableau', 'tableaux'), archived && count(archived, '1 tableau archivé', 'tableaux archivés')].filter(Boolean).join(' et ');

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

  return <Dialog title={`Retirer ${member.name} de l’espace\u00a0?`} icon="people" initialFocus={cancel} restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <p className="dialog-subtitle"><bdi>{member.email}</bdi></p>
    {!known ? !preview.error && <p className="field-hint" role="status">Lecture de ses tableaux…</p> : <>
      {owned > 0 && <div className="stack-form">
        <p><bdi>{member.name}</bdi> possède {boards} dans « {organization.name} ». Aucun ne sera effacé.</p>
        <label>Qui reçoit ses tableaux ?<select value={heirId} disabled={action.busy} onChange={event => setHeirId(event.currentTarget.value)}>
          {mayInherit && <option value={accountId}>Moi</option>}
          {heirs.map(({ userId, name, email }) => <option key={userId} value={userId}>{name} · {email}</option>)}
        </select></label>
      </div>}
      <ul className="admin-consequences" aria-label="Ce qui change">
        {owned > 0 && <>
          <li>{heirId === accountId ? 'Vous en devenez propriétaire et pourrez' : 'La personne choisie en devient propriétaire et pourra'} {owned === 1 ? 'l’ouvrir' : 'les ouvrir'}{archived > 0 && ', ou restaurer les archives'}.</li>
          <li>{owned === 1 ? 'Ses' : 'Leurs'} invitations en attente, liens visiteurs et jetons de lecture s’arrêtent. L’accès général repasse à « Restreint ».</li>
        </>}
        {whole && <li>Si ses tableaux changent encore, tous ceux que cette personne possède au moment du retrait seront transmis, et les notes privées non révélées effacées.</li>}
        {prepared > 0 && <li>Les notes préparées en privé dans {count(prepared, 'un tableau', 'tableaux')} seront effacées.</li>}
        {notes > 0 && <li>{count(notes, 'Une note privée non révélée sera effacée', 'notes privées non révélées seront effacées')}.</li>}
        <li>Les accès de cette personne à « {organization.name} » s’arrêtent tout de suite.</li>
        <li>Ce que cette personne a ajouté dans les tableaux partagés y reste.</li>
        <li>Ses tableaux personnels restent dans son compte.</li>
        <li>Pour revenir, il lui faudra un lien d’invitation. Un lien déjà créé et encore valable suffit : l’onglet « Invitations » permet de le révoquer.</li>
      </ul>
    </>}
    <Feedback error={action.error || preview.error} refresh={preview.error ? preview.refresh : undefined}/>
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={action.busy} onClick={close}>Annuler</button>
      <button type="button" className="button button-danger" disabled={action.busy || !token} onClick={() => void remove()}>
        {action.busy ? 'Retrait…' : owned ? 'Retirer et transmettre' : 'Retirer de l’espace'}</button></div>
  </Dialog>;
}
