import SettingsBlock, { Feedback, useRead } from '../admin/shared';
import AiConnection from './AiConnection';
import ApplicationAccounts from './ApplicationAccounts';
import ApplicationJournal from './ApplicationJournal';
import ApplicationSpaces from './ApplicationSpaces';
import type { ApplicationSection } from './application-place';
import { enforcedText, root, type Installation } from './shared';
import VisitorCeiling from './VisitorCeiling';
import '../workspace-library.css';
import '../admin/admin.css';
import './application.css';
import { plural, t } from '../i18n/text.ts';

/** Administration de toute l’installation. Le serveur vérifie le rôle à chaque requête et ne renvoie aucun contenu. */
export default function ApplicationPage({ accountId, section, onVerifyIdentity }: { accountId: string; section: ApplicationSection; onVerifyIdentity?: (button: HTMLButtonElement) => void }) {
  const { data, failure, refresh } = useRead<Installation>(`${root}/settings`, 'installation', accountId, true);
  return <div className="admin-page">
    <p className="application-boundary">{t('Ce rôle ne donne accès à aucun tableau : ni titre, ni contenu, seulement des nombres.')}</p>
    {failure?.code === 'organization_sso_required' && onVerifyIdentity && <button type="button" className="button button-secondary workspace-fit"
      onClick={event => onVerifyIdentity(event.currentTarget)}>{t('Vérifier mon identité')}</button>}
    <div className="admin-section">
      <Feedback error={failure?.message ?? ''} refresh={refresh}/>
      {!data && !failure && <p className="workspace-help" role="status">{t('Chargement…')}</p>}
      {data && section === 'visiteurs' && <VisitorCeiling installation={data} accountId={accountId} written={refresh}/>}
      {data && section === 'espaces' && <ApplicationSpaces installation={data} accountId={accountId} written={refresh}/>}
      {data && section === 'comptes' && <ApplicationAccounts accountId={accountId}/>}
      {data && section === 'connexion' && <SettingsBlock title={t('État de la connexion et de l’annuaire')}>
        <ul className="application-memberships">
          <li>{data.identity.enforcedSpaces ? enforcedText(data.identity.enforcedSpaces) : t('Aucun espace n’impose la connexion de l’organisation.')}</li>
          <li>{data.identity.directoryAccounts ? data.identity.directorySuspended > 1
            ? t('{count} comptes gérés par l’annuaire, dont {suspended} suspendus.', { count: data.identity.directoryAccounts, suspended: data.identity.directorySuspended })
            : plural(data.identity.directoryAccounts, '{count} compte géré par l’annuaire, dont {suspended} suspendu.', '{count} comptes gérés par l’annuaire, dont {suspended} suspendu.', { count: data.identity.directoryAccounts, suspended: data.identity.directorySuspended }) : t('Aucun compte n’est géré par un annuaire.')}</li>
        </ul>
        <p className="workspace-help">{t('La connexion et l’annuaire se règlent sur le serveur, par la personne qui exploite Canevif. Aucun secret n’est affiché ici. Les personnes qui administrent Canevif sont désignées de la même façon.')}</p>
      </SettingsBlock>}
      {data && section === 'connexion' && <AiConnection accountId={accountId}/>}
      {data && section === 'journal' && <ApplicationJournal accountId={accountId}/>}
    </div>
  </div>;
}
