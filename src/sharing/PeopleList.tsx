import { useId, useState } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest, Member } from '../model';
import { Avatar, IconButton } from '../ui';
import { directRole, roleNames, roleOf, roleRights, type AccessRight, type GrantedRole } from './access';
import { AccessSelect } from './AccessSelect';
import { roleOptions } from './InviteForm';

type Answer = { members: Member[] };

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

  /** Chaque étape réussie s’affiche et s’annonce aussitôt : si la suivante échoue, la fenêtre dit ce qui a vraiment changé. */
  async function change(task: (step: (answer: Answer, message: string) => void) => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await task((answer, message) => { onMembers(answer.members); setStatus(message); });
      setRemoving(null);
    } catch (failure) {
      setError(errorText(failure));
      // Un accès changé ailleurs : hors du tableau, rien n’annonce la nouvelle liste. Elle se relit pour que le choix suivant porte.
      if (typeof failure === 'object' && failure !== null && 'status' in failure && failure.status === 409) {
        await request<{ members: Member[] }>(`${board}?metadata=1`, 'GET', undefined, undefined, headers)
          .then(({ members: current }) => onMembers(current), () => {});
      }
    } finally { setBusy(false); }
  }

  /** Droit modifiable de la personne ; aucun quand elle ne tient son accès que d’un salon ou d’un groupe. */
  const changeableRole = (member: Member) => canManage && canChangeRoles && member.role !== 'owner' ? directRole(member) : null;
  const rightOf = (member: Member): AccessRight => member.facilitator ? 'facilitator' : changeableRole(member) ?? 'editor';
  const setRole = (member: Member, expectedRole: GrantedRole, role: GrantedRole) => request<Answer>(path, 'PATCH', { userId: member.userId, role, expectedRole }, undefined, headers);
  const designate = (member: Member, facilitator: boolean) => request<Answer>(`${board}/facilitators/${encodeURIComponent(member.userId)}`, 'PUT', { facilitator }, undefined, headers);
  const changeRight = (member: Member, right: AccessRight) => change(async step => {
    const granted = changeableRole(member);
    const finish = (answer: Answer) => {
      const current = answer.members.find(({ userId }) => userId === member.userId);
      const kept = current && rightOf(current) === right;
      step(answer, kept ? `Droit de ${member.name} modifié.` : '');
      if (!kept) throw new Error('Cet accès a changé entre-temps. Vérifiez la liste, puis recommencez.');
    };
    if (right === 'facilitator') {
      // Le droit de modifier vient avant l’animation, qui ne va pas sans lui.
      if (granted && member.role !== 'editor') {
        step(await setRole(member, granted, 'editor'), `${member.name} peut maintenant modifier le tableau, mais ne l’anime pas encore.`);
      }
      return finish(await designate(member, true));
    }
    // Perdre le droit de modifier retire l’animation du même coup ; tant qu’il reste, elle se retire à part.
    const keepsEditing = right === 'editor' || member.inheritedRole === 'editor' || member.groupRole === 'editor';
    if (!granted || member.facilitator && (right === granted || keepsEditing)) {
      const answer = await designate(member, false);
      if (!granted || right === granted) return finish(answer);
      step(answer, `${member.name} n’anime plus le tableau.`);
    }
    finish(await setRole(member, granted, right));
  });
  const remove = (member: Member) => change(async step => {
    const answer = await request<Answer>(`${path}?email=${encodeURIComponent(member.email)}`, 'DELETE', undefined, undefined, headers);
    const remaining = answer.members.find(item => item.userId === member.userId);
    const message = remaining ? `Accès direct retiré. Rôle actif · ${roleNames[remaining.role]}.` : 'Accès retiré.';
    step(answer, message);
    notify(message);
  });

  return <section className="share-members" aria-labelledby={heading}>
    <h3 id={heading}>Personnes ayant accès {members && <span>{members.length}</span>}</h3>
    {members ? <ul>{members.map(member => {
      const inherited = member.inheritedRole || member.groupRole;
      const granted = canManage && member.role !== 'owner' ? directRole(member) : null;
      const scope = inherited ? 'direct ' : '';
      const changeable = changeableRole(member);
      return <li key={member.userId}>
        <Avatar name={member.name} small/>
        <span><strong>{member.name}{member.userId === accountId && <span> (vous)</span>}</strong>{member.email && <small>{member.email}</small>}
          {member.inheritedRole && <small>Salon · {roleNames[member.inheritedRole]}</small>}
          {member.groupRole && <small>Groupe · {roleNames[member.groupRole]}</small>}</span>
        {changeable || canDesignate && member.role === 'editor' ? <AccessSelect<AccessRight> aria-label={`Droit ${granted ? scope : ''}de ${member.name}`} busy={busy}
          value={rightOf(member)} onChoose={right => void changeRight(member, right)}>
          {canDesignate && <option value="facilitator">Peut animer</option>}
          {changeable ? roleOptions : <option value="editor">{roleRights.editor}</option>}
        </AccessSelect> : <span className="access-role">{roleOf(member)}</span>}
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
    {status && <p className="field-hint" role="status">{status}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
