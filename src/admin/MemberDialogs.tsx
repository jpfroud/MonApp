import { useEffect, useRef, useState, type FormEvent } from 'react';
import { roomRoleLabels, type Organization, type Room, type RoomRole } from '../home/home-data';
import { ApiError, organizationsPath, request } from '../home/workspace-api';
import { Dialog } from '../ui';
import { useHeldAddress } from './admin-place';
import type { AdminMember } from './AdminMembers';
import { Feedback, useAction } from './shared';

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
            role ? { role } : undefined, { 'X-MonApp-Account': accountId });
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

/** Retrait d’une personne, avec ce que deviennent ses accès et ses contenus. */
export function RemoveMemberDialog({ member, organization, accountId, restoreFocus, refresh, removed, close }: {
  member: AdminMember; organization: Organization; accountId: string; restoreFocus: HTMLElement; refresh: () => void; removed: () => void; close: () => void;
}) {
  const action = useAction();
  useHeldAddress(action.busy);
  const cancel = useRef<HTMLButtonElement>(null);
  const { active, archived } = member.boards ?? { active: 0, archived: 0 };
  const latest = useRef(refresh);
  // La liste peut dater : la relire avant de décider, par exemple après un transfert de propriété.
  useEffect(() => { latest.current(); }, []);

  async function remove() {
    const done = await action.run(signal => request(`${organizationsPath}/${encodeURIComponent(organization.id)}/members/${encodeURIComponent(member.userId)}`,
      signal, 'DELETE', undefined, { 'X-MonApp-Account': accountId }), removed);
    if (!done) refresh();
  }

  return <Dialog title={`Retirer ${member.name} de l’espace\u00a0?`} icon="people" initialFocus={cancel} restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <p className="dialog-subtitle"><bdi>{member.email}</bdi></p>
    {active > 0 ? <div className="admin-consequences">
      <p>{member.name} possède encore {count(active, 'un tableau actif', 'tableaux actifs')} dans « {organization.name} ».</p>
      <p>Un tableau a toujours un propriétaire : cette personne doit d’abord en transférer la propriété, depuis « Partager », ou l’archiver.
        {member.suspended && ' Son compte est suspendu : réactivez-le dans l’annuaire pour qu’elle puisse le faire.'}</p>
    </div> : <ul className="admin-consequences">
      <li>Ses accès aux salons et aux tableaux de « {organization.name} » s’arrêtent tout de suite.</li>
      <li>Ce que cette personne a ajouté dans les tableaux partagés y reste.</li>
      {archived > 0 && <li>{archived === 1 ? 'Son tableau archivé reste' : `Ses ${archived} tableaux archivés restent`} dans l’espace.
        Seule cette personne pourra {archived === 1 ? 'le' : 'les'} restaurer, si elle revient avant la fin du délai de 90 jours.</li>}
      <li>Ses tableaux personnels restent dans son compte.</li>
      <li>Pour revenir, il lui faudra un lien d’invitation. Un lien déjà créé et encore valable suffit.</li>
    </ul>}
    <Feedback error={action.error}/>
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={action.busy} onClick={close}>{active ? 'Fermer' : 'Annuler'}</button>
      {!active && <button type="button" className="button button-danger" disabled={action.busy} onClick={() => void remove()}>{action.busy ? 'Retrait…' : 'Retirer de l’espace'}</button>}</div>
  </Dialog>;
}
