import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import DirectoryGroups from '../DirectoryGroups';
import type { Organization, Room } from '../home/home-data';
import { organizationsPath, useCollection } from '../home/workspace-api';
import OrganizationActivityAudience from '../OrganizationActivityAudience';
import { emptyAuditFilters } from '../OrganizationAuditFilters';
import OrganizationClassification from '../OrganizationClassification';
import OrganizationClassificationAutomation from '../OrganizationClassificationAutomation';
import OrganizationDiscovery from '../OrganizationDiscovery';
import OrganizationRetention from '../OrganizationRetention';
import OrganizationSsoPreflight from '../OrganizationSsoPreflight';
import OrganizationVisitorLinkPolicy from '../OrganizationVisitorLinkPolicy';
import type { AdminSection } from './admin-place';
import AdminMembers, { type AdminMember } from './AdminMembers';
import AdminOverview, { type Overview } from './AdminOverview';
import AuditLog from './AuditLog';
import AiPolicy from './AiPolicy';
import GuestFiles from './GuestFiles';
import MemberRules from './MemberRules';
import { accountRequest, useRead } from './shared';
import SpaceName from './SpaceName';
import SpaceOpening from './SpaceOpening';
import SpaceColorSettings from './SpaceColorSettings';
import VisitorOptions from './VisitorOptions';
import '../workspace-library.css';
import './admin.css';
import { t } from '../i18n/text.ts';

const BulkMuralImport = lazy(() => import('../mural-import/BulkMuralImport'));

/** Une rubrique déjà ouverte reste en place, cachée : une saisie en cours survit au passage par une autre rubrique. */
function Kept({ open, children }: { open: boolean; children: ReactNode }) {
  const visited = useRef(open);
  visited.current ||= open;
  return <div className="admin-section" hidden={!open}>{visited.current && children}</div>;
}

/** Page Administration d’un espace, réservée à qui l’administre. Le serveur vérifie ce droit à chaque lecture. */
export default function AdminPage({ organization, accountId, section, rooms, roomError, refreshRooms, openRooms, renamed, onClassificationPublished, onVerifyIdentity }: {
  organization: Organization; accountId: string; section: AdminSection; rooms: readonly Room[] | null; roomError: string; refreshRooms: () => void;
  openRooms: () => void; /** L’espace a un nouveau nom : les listes se relisent. */ renamed: () => void; onClassificationPublished: () => void; onVerifyIdentity?: (button: HTMLButtonElement) => void;
}) {
  const path = `${organizationsPath}/${encodeURIComponent(organization.id)}`;
  const request = useMemo(() => accountRequest(accountId), [accountId]);
  const overview = useRead<Overview>(`${path}/overview`, 'overview', accountId, section === 'apercu');
  const members = useCollection<AdminMember>(`${path}/members?details=1`, 'members', accountId);
  // Une invitation acceptée entre-temps : la liste, et les noms du journal, se relisent en y revenant.
  const readMembers = members.refresh;
  const entered = useRef(section);
  useEffect(() => {
    if (entered.current === section) return;
    entered.current = section;
    if (section === 'membres' || section === 'journal') readMembers();
  }, [section, readMembers]);
  const [visitorRevision, setVisitorRevision] = useState(0);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [auditFilters, setAuditFilters] = useState(emptyAuditFilters);
  const needsProof = overview.failure?.code === 'organization_sso_required' || members.code === 'organization_sso_required';
  return <div className="admin-page">
    {needsProof && onVerifyIdentity && <button type="button" className="button button-secondary workspace-fit"
      onClick={event => onVerifyIdentity(event.currentTarget)}>{t('Vérifier mon identité')}</button>}
    {section === 'apercu' && <div className="admin-section"><AdminOverview organizationId={organization.id} overview={overview.data} failure={overview.failure}
      refresh={overview.refresh} openRooms={openRooms}/>
      <SpaceName key={organization.id} organization={organization} accountId={accountId} renamed={renamed}/></div>}
    <Kept open={section === 'membres'}>
      <AdminMembers visible={section === 'membres'} organization={organization} accountId={accountId} members={members.items} error={members.error} rooms={rooms} roomError={roomError}
        refreshRooms={refreshRooms} refresh={members.refresh}
        removed={userIds => {
          members.update(items => items.filter(member => !userIds.includes(member.userId)));
          members.refresh();
        }}/>
      {organization.administrators && <SpaceOpening path={`${path}/openings`} accountId={accountId} open={section === 'membres'} admitted={members.refresh}/>}
    </Kept>
    <Kept open={section === 'connexion'}>
      {section === 'connexion' && <DirectoryGroups organizationId={organization.id} accountId={accountId}/>}
      <OrganizationSsoPreflight path={`${path}/sso/preflight`} request={request} onVerifyIdentity={onVerifyIdentity}/>
    </Kept>
    <Kept open={section === 'partage'}>
      <MemberRules path={`${path}/member-rules`} accountId={accountId} open={section === 'partage'}/>
      {organization.administrators && <GuestFiles path={`${path}/file-policy`} accountId={accountId} open={section === 'partage'}/>}
      {organization.role !== 'owner' && <p className="field-hint">{t('Seul le propriétaire de l’espace modifie les réglages suivants.')}</p>}
      <fieldset className="admin-reserved" disabled={organization.role !== 'owner'}>
      <VisitorOptions path={`${path}/visitor-options`} accountId={accountId} open={section === 'partage'} changed={() => setVisitorRevision(value => value + 1)}/>
      <OrganizationVisitorLinkPolicy key={visitorRevision} path={`${path}/visitor-link-policy`} open={section === 'partage'} request={request}/>
      <OrganizationActivityAudience path={`${path}/activity-audience-policy`} open={section === 'partage'} request={request}/>
      </fieldset>
    </Kept>
    <Kept open={section === 'donnees'}>
      <OrganizationClassification path={`${path}/classification`} onPublished={() => {
        setCatalogRevision(value => value + 1);
        onClassificationPublished();
      }} request={request}/>
      <OrganizationDiscovery open={section === 'donnees'} path={`${path}/data-discovery`} catalogRevision={catalogRevision} request={request}/>
      <OrganizationClassificationAutomation path={`${path}/classification/automation`} request={request}/>
      {organization.ai && <AiPolicy key={catalogRevision} path={`${path}/ai-policy`} accountId={accountId} open={section === 'donnees'}/>}
      {section === 'donnees' && <OrganizationRetention mayRelease={organization.role === 'owner'} path={`${path}/retention`} request={request} onVerifyIdentity={onVerifyIdentity}/>}
    </Kept>
    <Kept open={section === 'couleurs'}>
      {organization.administrators ? <SpaceColorSettings path={`${path}/color-palette`} accountId={accountId} open={section === 'couleurs'}/>
        : <p className="field-hint">{t('Les couleurs de l’espace ne sont pas activées sur ce serveur.')}</p>}
    </Kept>
    <Kept open={section === 'mural'}>
      {organization.role === 'owner' ? <Suspense fallback={<p className="field-hint" role="status">{t('Chargement…')}</p>}>
        <BulkMuralImport organizationId={organization.id} accountId={accountId} refreshRooms={refreshRooms}/></Suspense>
        : <p className="field-hint">{t('Seul le propriétaire de l’espace importe les tableaux de Mural.')}</p>}
    </Kept>
    {section === 'journal' && <div className="admin-section"><AuditLog path={path} accountId={accountId} members={members.items} rooms={rooms}
      filters={auditFilters} setFilters={setAuditFilters}/></div>}
  </div>;
}
