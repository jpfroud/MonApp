import { useId, useState } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest, Member } from '../model';
import { Avatar, IconButton } from '../ui';
import { directRole, grantedRoles, roleNames, roleOf, roleRights, type AccessRight, type GrantedRole } from './access';
import { AccessSelect } from './AccessSelect';
import { roleOptions } from './InviteForm';
import { t } from '../i18n/text.ts';

type Answer = { members: Member[] };

/**
 * Personnes ayant accès. Le propriétaire change le droit sur la ligne, animation comprise ; un accès hérité d’un salon ou
 * d’un groupe s’affiche sans se modifier ici, mais qui en tient le droit de modifier peut animer.
 */
export function PeopleList({ boardId, accountId, request, members, unavailable, canManage, canChangeRoles, canDesignate, openRole, checkEntry, onEntryClosed, onMembers }: {
  boardId: string; accountId: string; request: ApiRequest; members?: Member[]; unavailable: boolean; canManage: boolean; canChangeRoles: boolean; canDesignate: boolean;
  /** Droit que l’accès général rendrait à une personne retirée ou abaissée ; `null` si l’entrée est fermée. */
  openRole: GrantedRole | 'unknown' | null; checkEntry: () => void; onEntryClosed: () => void;
  onMembers: (members: Member[]) => void;
}) {
  const heading = useId();
  const [removing, setRemoving] = useState<string | null>(null);
  const [lowering, setLowering] = useState<{ userId: string; right: GrantedRole } | null>(null);
  const openEntry = openRole !== null;
  const unknown = openRole === 'unknown';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const board = `/boards/${encodeURIComponent(boardId)}`;
  const path = `${board}/share`;
  const headers = { 'X-Canevif-Account': accountId };

  /** Chaque étape réussie s’affiche et s’annonce aussitôt : si la suivante échoue, la fenêtre dit ce qui a vraiment changé. */
  async function change(task: (step: (answer: Answer, message: string) => void) => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await task((answer, message) => { onMembers(answer.members); setStatus(message); });
      setRemoving(null);
      setLowering(null);
    } catch (failure) {
      setError(errorText(failure));
      // Un accès changé ailleurs, ou un envoi dont la réponse s’est perdue : hors du tableau, rien n’annonce la liste. Elle se relit.
      await request<{ members: Member[] }>(`${board}?metadata=1`, 'GET', undefined, undefined, headers)
        .then(({ members: current }) => onMembers(current), () => {});
    } finally { setBusy(false); }
  }

  /** Droit modifiable de la personne ; aucun quand elle ne tient son accès que d’un salon ou d’un groupe. */
  const changeableRole = (member: Member) => canManage && canChangeRoles && member.role !== 'owner' ? directRole(member) : null;
  const rightOf = (member: Member): AccessRight => member.facilitator ? 'facilitator' : changeableRole(member) ?? 'editor';
  const setRole = (member: Member, expectedRole: GrantedRole, role: GrantedRole, restrict = false) => request<Answer>(path, 'PATCH', { userId: member.userId, role, expectedRole, ...(restrict && { restrict }) }, undefined, headers);
  const designate = (member: Member, facilitator: boolean) => request<Answer>(`${board}/facilitators/${encodeURIComponent(member.userId)}`, 'PUT', { facilitator }, undefined, headers);
  const changeRight = (member: Member, right: AccessRight, restrict = false) => change(async step => {
    const granted = changeableRole(member);
    const finish = (answer: Answer) => {
      const current = answer.members.find(({ userId }) => userId === member.userId);
      const kept = current && rightOf(current) === right;
      step(answer, kept ? t('Droit de {name} modifié.', { name: member.name }) : '');
      if (!kept) throw new Error(t('Cet accès a changé entre-temps. Vérifiez la liste, puis recommencez.'));
    };
    if (right === 'facilitator') {
      // Le droit de modifier vient avant l’animation, qui ne va pas sans lui.
      if (granted && member.role !== 'editor') {
        step(await setRole(member, granted, 'editor'), t('{name} peut maintenant modifier le tableau.', { name: member.name }));
      }
      return finish(await designate(member, true));
    }
    // Donner un moindre droit retire l’animation du même coup ; celui de modifier la laisserait.
    if (!granted || member.facilitator && (right === granted || right === 'editor')) {
      const answer = await designate(member, false);
      if (!granted || right === granted) return finish(answer);
      step(answer, t('{name} n’anime plus le tableau.', { name: member.name }));
    }
    const answer = await setRole(member, granted, right, restrict);
    if (restrict) onEntryClosed();
    finish(answer);
  });
  /** Un droit plus faible que l’accès général ne tiendrait pas : la personne le retrouverait en rouvrant le tableau. */
  function chooseRight(member: Member, right: AccessRight) {
    setRemoving(null);
    setLowering(null);
    if (right !== 'facilitator' && openRole && changeableRole(member) && (unknown ? right !== 'editor' : grantedRoles.indexOf(right) > grantedRoles.indexOf(openRole))) {
      setError('');
      setStatus('');
      setLowering({ userId: member.userId, right });
    } else void changeRight(member, right);
  }
  const remove = (member: Member, restrict: boolean) => change(async step => {
    const answer = await request<Answer>(`${path}?member=${encodeURIComponent(member.userId)}${restrict ? '&restrict=1' : ''}`, 'DELETE', undefined, undefined, headers);
    if (restrict) onEntryClosed();
    const remaining = answer.members.find(item => item.userId === member.userId);
    step(answer, remaining ? t('Accès direct retiré. Rôle actif · {roleNames}.', { roleNames: roleNames[remaining.role] }) : t('Accès retiré.'));
  });

  return <section className="share-members" aria-labelledby={heading}>
    <h3 id={heading}>{t('Personnes ayant accès')} {members && <span>{members.length}</span>}</h3>
    {members ? <ul>{members.map(member => {
      const inherited = member.inheritedRole || member.groupRole;
      const granted = canManage && member.role !== 'owner' ? directRole(member) : null;
      const changeable = changeableRole(member);
      return <li key={member.userId}>
        <Avatar name={member.name} small/>
        <span><strong>{member.name}{member.userId === accountId && <span>{' '}{t('(vous)')}</span>}</strong>{member.email && <small>{member.email}</small>}
          {member.inheritedRole && member.role !== 'owner' && <small>{t('Salon · {roleNames}', { roleNames: roleNames[member.inheritedRole] })}</small>}
          {member.groupRole && <small>{t('Groupe · {roleNames}', { roleNames: roleNames[member.groupRole] })}</small>}</span>
        {changeable || canDesignate && member.role === 'editor' ? <AccessSelect<AccessRight> aria-label={granted && inherited ? t('Droit direct de {name}', { name: member.name }) : t('Droit de {name}', { name: member.name })} busy={busy}
          value={rightOf(member)} onChoose={right => chooseRight(member, right)}>
          {canDesignate && <option value="facilitator">{t('Peut animer')}</option>}
          {changeable ? roleOptions : <option value="editor">{roleRights.editor}</option>}
        </AccessSelect> : <span className="access-role">{roleOf(member)}</span>}
        {granted && <IconButton icon="trash" label={inherited ? t('Retirer l’accès direct de {name}', { name: member.name }) : t('Retirer l’accès de {name}', { name: member.name })} onClick={() => { setError(''); setStatus(''); setLowering(null); setRemoving(member.userId); checkEntry(); }} disabled={busy}/>}
        {lowering?.userId === member.userId && <div className="share-confirm" role="group" aria-label={t('Baisser le droit de {name} ?', { name: member.name })}>
          <p>{unknown ? t('L’accès général n’a pas pu être vérifié : {name} pourrait retrouver un droit plus large en rouvrant le tableau.', { name: member.name })
            : t('L’accès général donne « {right} » : {name} retrouvera ce droit en rouvrant le tableau.', { right: openRole ? roleRights[openRole] : '', name: member.name })}{' '}{t('Pour que « {roleRights} » tienne, repassez aussi à « Restreint ».', { roleRights: roleRights[lowering.right] })}</p>
          <div className="button-row">
            <button type="button" className="button button-secondary" onClick={() => setLowering(null)}>{t('Annuler')}</button>
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => void changeRight(member, lowering.right)}>{t('Baisser seulement')}</button>
            <button type="button" className="button button-danger" disabled={busy} onClick={() => void changeRight(member, lowering.right, true)}>{t('Baisser et repasser à Restreint')}</button>
          </div>
        </div>}
        {removing === member.userId && <div className="share-confirm" role="group" aria-label={inherited ? t('Retirer l’accès direct de {name} ?', { name: member.name }) : t('Retirer l’accès de {name} ?', { name: member.name })}>
          <p>{inherited ? t('Retirer l’accès direct de {name} à ce tableau ?', { name: member.name }) : t('Retirer l’accès de {name} à ce tableau ?', { name: member.name })}</p>
          {openEntry && <p>{unknown ? t('L’accès général n’a pas pu être vérifié : cette personne pourrait revenir en rouvrant le lien.') : t('L’accès général est ouvert : cette personne pourra revenir en rouvrant le lien.')}{' '}{t('Pour l’empêcher, repassez aussi à « Restreint ».')}</p>}
          <div className="button-row">
            <button type="button" className="button button-secondary" onClick={() => setRemoving(null)}>{t('Annuler')}</button>
            <button type="button" className={`button ${openEntry ? 'button-secondary' : 'button-danger'}`} disabled={busy} onClick={() => void remove(member, false)}>{inherited ? t('Retirer l’accès direct') : t('Retirer l’accès')}</button>
            {openEntry && <button type="button" className="button button-danger" disabled={busy} onClick={() => void remove(member, true)}>{t('Retirer et repasser à Restreint')}</button>}
          </div>
        </div>}
      </li>;
    })}</ul> : <p className="field-hint" role="status">{unavailable ? t('La liste des accès est indisponible.') : t('Chargement des accès…')}</p>}
    {status && <p className="field-hint" role="status">{status}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
