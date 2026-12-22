import { useId, useState } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest, Member } from '../model';
import { Avatar, IconButton } from '../ui';
import { directRole, roleNames, roleRights, type AccessRight, type GrantedRole } from './access';
import { AccessSelect } from './AccessSelect';
import { roleOptions } from './InviteForm';

/**
 * Personnes ayant accès. Le propriétaire change le droit sur la ligne, animation comprise ; un accès hérité d’un salon ou
 * d’un groupe s’affiche sans se modifier ici, mais qui en tient le droit de modifier peut animer.
 */
export function PeopleList({ boardId, accountId, request, members, unavailable, canManage, canChangeRoles, canDesignate, onMembers, notify }: {
  boardId: string; accountId: string; request: ApiRequest; members?: Member[]; unavailable: boolean; canManage: boolean; canChangeRoles: boolean; canDesignate: boolean;
  onMembers: (members: Member[]) => void; notify: (message: string) => void;
}) {
  const heading = useId();
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const board = `/boards/${encodeURIComponent(boardId)}`;
  const path = `${board}/share`;
  const headers = { 'X-MonApp-Account': accountId };

  async function change(task: () => Promise<{ members: Member[] }>, done: (members: Member[]) => string) {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const { members: next } = await task();
      onMembers(next);
      setRemoving(null);
      setStatus(done(next));
    } catch (failure) {
      setError(errorText(failure));
      // Un accès changé ailleurs : hors du tableau, rien n’annonce la nouvelle liste. Elle se relit pour que le choix suivant porte.
      if (typeof failure === 'object' && failure !== null && 'status' in failure && failure.status === 409) {
        await request<{ members: Member[] }>(`${board}?metadata=1`, 'GET', undefined, undefined, headers)
          .then(({ members: current }) => onMembers(current), () => {});
      }
    } finally { setBusy(false); }
  }

  type Answer = { members: Member[] };
  const setRole = (member: Member, expectedRole: GrantedRole, role: GrantedRole) => request<Answer>(path, 'PATCH', { userId: member.userId, role, expectedRole }, undefined, headers);
  const designate = (member: Member, facilitator: boolean) => request<Answer>(`${board}/facilitators/${encodeURIComponent(member.userId)}`, 'PUT', { facilitator }, undefined, headers);
  // Le droit de modifier vient avant l’animation, et l’animation se retire avant lui : chaque moitié s’affiche si la suivante échoue.
  const changeRight = (member: Member, granted: GrantedRole | null, right: AccessRight) => change(async () => {
    if (right === 'facilitator') {
      if (granted && member.role !== 'editor') onMembers((await setRole(member, granted, 'editor')).members);
      return designate(member, true);
    }
    if (!granted) return designate(member, false);
    if (member.facilitator) {
      const answer = await designate(member, false);
      if (right === granted) return answer;
      onMembers(answer.members);
    }
    return setRole(member, granted, right);
  }, () => `Droit de ${member.name} modifié.`);
  const remove = (member: Member) => change(
    () => request(`${path}?email=${encodeURIComponent(member.email)}`, 'DELETE', undefined, undefined, headers), next => {
      const remaining = next.find(item => item.userId === member.userId);
      const message = remaining ? `Accès direct retiré. Rôle actif · ${roleNames[remaining.role]}.` : 'Accès retiré.';
      notify(message);
      return message;
    });

  return <section className="share-members" aria-labelledby={heading}>
    <h3 id={heading}>Personnes ayant accès {members && <span>{members.length}</span>}</h3>
    {members ? <ul>{members.map(member => {
      const inherited = member.inheritedRole || member.groupRole;
      const granted = canManage && member.role !== 'owner' ? directRole(member) : null;
      const scope = inherited ? 'direct ' : '';
      const changeable = canChangeRoles ? granted : null;
      return <li key={member.userId}>
        <Avatar name={member.name} small/>
        <span><strong>{member.name}{member.userId === accountId && <span> (vous)</span>}</strong>{member.email && <small>{member.email}</small>}
          {member.inheritedRole && <small>Salon · {roleNames[member.inheritedRole]}</small>}
          {member.groupRole && <small>Groupe · {roleNames[member.groupRole]}</small>}</span>
        {changeable || canDesignate && member.role === 'editor' ? <AccessSelect<AccessRight> aria-label={`Droit ${granted ? scope : ''}de ${member.name}`} busy={busy}
          value={member.facilitator ? 'facilitator' : changeable ?? 'editor'} onChoose={right => void changeRight(member, changeable, right)}>
          {canDesignate && <option value="facilitator">Peut animer</option>}
          {changeable ? roleOptions : <option value="editor">{roleRights.editor}</option>}
        </AccessSelect> : <span className="access-role">{member.facilitator ? 'Animateur' : roleNames[member.role]}</span>}
        {granted && <IconButton icon="trash" label={`Retirer l’accès ${scope}de ${member.name}`} onClick={() => { setError(''); setStatus(''); setRemoving(member.userId); }} disabled={busy}/>}
        {removing === member.userId && <div className="share-confirm" role="group" aria-label={`Retirer l’accès ${scope}de ${member.name} ?`}>
          <p>Retirer l’accès {scope}de {member.name} à ce tableau ?</p>
          <div className="button-row">
            <button type="button" className="button button-secondary" onClick={() => setRemoving(null)}>Annuler</button>
            <button type="button" className="button button-danger" disabled={busy} onClick={() => void remove(member)}>Retirer l’accès{inherited ? ' direct' : ''}</button>
          </div>
        </div>}
      </li>;
    })}</ul> : <p className="field-hint" role="status">{unavailable ? 'La liste des accès est indisponible.' : 'Chargement des accès…'}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {status && <p className="field-hint" role="status">{status}</p>}
  </section>;
}
