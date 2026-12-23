import { Feedback, accountRequest, useAction } from '../admin/shared';
import { spaceInitial, type SuspendedSpace } from './home-data';
import { organizationsPath } from './workspace-api';

const states = { none: 'Votre accès est désactivé.', pending: 'Votre accès est désactivé. Demande envoyée, en attente de réponse.',
  declined: 'Votre accès est désactivé. Votre demande a été refusée : vous pourrez la refaire sept jours après ce refus.' };

function SuspendedRow({ space: { id, name, request }, accountId, changed }: { space: SuspendedSpace; accountId: string; changed: () => void }) {
  const action = useAction();
  const ask = () => action.run(signal => accountRequest(accountId)(`${organizationsPath}/${encodeURIComponent(id)}/reactivation`, signal, 'POST', {}), changed);
  return <li>
    <i aria-hidden="true">{spaceInitial(name)}</i>
    <div><h2><bdi>{name}</bdi></h2><p role="status">{states[request]}</p><Feedback error={action.error}/></div>
    <span>{request === 'none' && <button type="button" className="button button-secondary" aria-label={`Demander la réactivation dans ${name}`} disabled={action.busy}
      onClick={() => void ask()}>{action.busy ? 'Envoi…' : 'Demander la réactivation'}</button>}</span>
  </li>;
}

/** Les espaces où ce compte est désactivé : leur nom et sa demande, rien d’autre. */
export default function SuspendedSpaces({ spaces, accountId, changed }: { spaces: readonly SuspendedSpace[]; accountId: string; changed: () => void }) {
  return spaces.length > 0 && <ul className="spaces-list" aria-label="Espaces désactivés">{spaces.map(space =>
    <SuspendedRow key={space.id} space={space} accountId={accountId} changed={changed}/>)}</ul>;
}
