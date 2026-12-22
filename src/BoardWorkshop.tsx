import Activities from './Activities';
import ActivityAudienceControls from './ActivityAudienceControls';
import type { ActivityResultAttemptCache } from './ActivityResultActions';
import PrivateWorkshop from './PrivateWorkshop';
import Workshop from './Workshop';
import WorkshopLockFamilies, { type LockFamiliesProps } from './WorkshopLockFamilies';
import FacilitatorV3ReleasePanel, { type V3ReleaseTransport } from './FacilitatorV3ReleasePanel';
import WorkshopTools, { type WorkshopToolsProps } from './WorkshopTools';
import type { Point, Role } from './model';
import { workshopTitles, type WorkshopSection } from './workshop-sections';

/** Un seul outil d’animation à la fois : celui choisi dans le menu « Animer ». */
export default function BoardWorkshop({ section, boardId, role, accountId, privateRevision, allowActivityAudience, activityAudienceOrganization, draftScope, attemptCache, getCenter, onInserted, tools, locks, v3Release }: {
  section: WorkshopSection;
  boardId: string;
  role: Role;
  accountId: string;
  privateRevision: number;
  allowActivityAudience: boolean;
  activityAudienceOrganization: boolean;
  draftScope?: string;
  attemptCache: ActivityResultAttemptCache;
  getCenter: () => Point;
  onInserted: (ids: string[]) => void;
  tools?: WorkshopToolsProps;
  locks?: LockFamiliesProps;
  v3Release?: V3ReleaseTransport;
}) {
  if (section === 'timer' || section === 'vote') return <Workshop section={section} boardId={boardId} accountId={accountId} role={role}/>;
  return <div className="workshop" role="group" aria-label={workshopTitles[section]}>
    {section === 'private' && <PrivateWorkshop boardId={boardId} accountId={accountId} revision={privateRevision} getCenter={getCenter}/>}
    {section === 'activities' && <Activities boardId={boardId} role={role} accountId={accountId} draftScope={draftScope} attemptCache={attemptCache}
      audienceControls={allowActivityAudience ? activeActivityId => <ActivityAudienceControls
        boardId={boardId} accountId={accountId} activeActivityId={activeActivityId} organization={activityAudienceOrganization}/> : undefined}
      getCenter={getCenter} onInserted={onInserted}/>}
    {section === 'tools' && (tools ? <WorkshopTools {...tools}/> : <p className="workshop-muted">Ce réglage n’est pas disponible pour le moment.</p>)}
    {section === 'locks' && <>
      {locks ? <WorkshopLockFamilies key={draftScope} {...locks}/> : <p className="workshop-muted">Le verrouillage par type n’est pas disponible pour le moment.</p>}
      {v3Release && <FacilitatorV3ReleasePanel key={`v3-${draftScope}`} transport={v3Release}/>}
    </>}
  </div>;
}
