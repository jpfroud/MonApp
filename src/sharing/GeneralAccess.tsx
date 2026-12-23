import { Globe, Lock, Users } from 'lucide-react';
import { useId } from 'react';
import type { BoardSummary } from '../model';
import { roleRights, type GrantedRole } from './access';
import { AccessSelect } from './AccessSelect';
import { roleOptions } from './InviteForm';
import { linkEffect, type Audience, type GeneralAccessState } from './use-general-access';

const accountsName = 'Toute personne ayant un compte';

/** Première ligne d’« Accès par le lien » : qui entre avec son compte, et avec quel droit. Le choix s’applique aussitôt. */
export function GeneralAccessRow({ access, classification, hintId: description }: { access: GeneralAccessState; classification: BoardSummary['classification']; hintId: string }) {
  const heading = useId();
  const { state, failed, busy, error, notice, choose } = access;
  const general = state?.general ?? null;
  const audience: Audience = general?.audience ?? 'restricted';
  const role: GrantedRole = general?.role ?? 'viewer';
  const Symbol = audience === 'accounts' ? Globe : audience === 'members' ? Users : Lock;
  const hint = !state ? failed ? 'L’accès général n’a pas pu être vérifié.' : 'Lecture de l’accès général…'
    : !general ? 'Seules les personnes ajoutées au tableau peuvent l’ouvrir.'
      : general.active ? linkEffect(access) : `« ${accountsName} » n’est plus permis ici : personne n’entre par ce lien.`;
  // Un niveau fermé reste dans la liste, avec sa raison.
  const closed = !state || state.accountsAvailable ? '' : state.organizationName !== undefined
    ? ` · impossible : ce tableau est réservé à ${state.organizationName}` : ' · désactivé sur cette installation';
  return <section className="share-anyone share-general" aria-labelledby={heading}>
    <h4 id={heading} className="sr-only">Accès général</h4>
    <div className="share-anyone-row">
      <span className="share-anyone-icon" aria-hidden="true"><Symbol size={17}/></span>
      <div>
        {state ? <AccessSelect<Audience> aria-labelledby={heading} aria-describedby={description} busy={busy} value={audience} onChoose={next => void choose(next, role)}>
          <option value="restricted">Restreint</option>
          {state.organizationName !== undefined && <option value="members">Membres de {state.organizationName}</option>}
          <option value="accounts" disabled={!state.accountsAvailable}>{accountsName}{closed}</option>
        </AccessSelect> : <strong aria-hidden="true">Accès général</strong>}
        <p id={description} className="field-hint">{hint}</p>
      </div>
      {general && <AccessSelect<GrantedRole> aria-label="Droit donné par le lien" busy={busy || !general.active} value={role}
        onChoose={next => void choose(audience, next)}>{roleOptions}</AccessSelect>}
    </div>
    {general?.active && notice && <p className="field-hint">Les personnes déjà entrées gardent leur droit. Une personne qui a moins que « {roleRights[role]} » reçoit ce droit en rouvrant le tableau.</p>}
    {general?.active && classification?.restrictReplication && <p className="share-warning" role="note">L’étiquette « {classification.name} » réserve la copie du contenu au propriétaire, mais ce lien ouvre le tableau au-delà des personnes choisies.</p>}
    {notice && <p className={general ? 'sr-only' : 'field-hint'} role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {failed && <button type="button" className="text-button" onClick={access.reload}>Actualiser l’accès général</button>}
  </section>;
}
