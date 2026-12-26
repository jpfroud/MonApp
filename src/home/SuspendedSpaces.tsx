import { Feedback, accountRequest, useAction } from '../admin/shared';
import { spaceInitial, type SuspendedSpace } from './home-data';
import { organizationsPath } from './workspace-api';
import { t } from '../i18n/text.ts';

const states = { none: t('Votre accès est désactivé.'), pending: t('Votre accès est désactivé. Demande envoyée, en attente de réponse.'),
  declined: t('Votre accès est désactivé. Votre demande a été refusée : vous pourrez la refaire sept jours après ce refus.') };

function SuspendedRow({ space: { id, name, request }, accountId, changed }: { space: SuspendedSpace; accountId: string; changed: () => void }) {
  const action = useAction();
  const ask = () => action.run(signal => accountRequest(accountId)(`${organizationsPath}/${encodeURIComponent(id)}/reactivation`, signal, 'POST', {}), changed);
  return <li>
    <i aria-hidden="true">{spaceInitial(name)}</i>
    <div><h2><bdi>{name}</bdi></h2><p role="status">{states[request]}</p><Feedback error={action.error}/></div>
    <span>{request === 'none' && <button type="button" className="button button-secondary" aria-label={t('Demander la réactivation dans {name}', { name })} disabled={action.busy}
      onClick={() => void ask()}>{action.busy ? t('Envoi…') : t('Demander la réactivation')}</button>}</span>
  </li>;
}

/** Les espaces où ce compte est désactivé : leur nom et sa demande, rien d’autre. */
export default function SuspendedSpaces({ spaces, accountId, changed }: { spaces: readonly SuspendedSpace[]; accountId: string; changed: () => void }) {
  return spaces.length > 0 && <ul className="spaces-list" aria-label={t('Espaces désactivés')}>{spaces.map(space =>
    <SuspendedRow key={space.id} space={space} accountId={accountId} changed={changed}/>)}</ul>;
}
