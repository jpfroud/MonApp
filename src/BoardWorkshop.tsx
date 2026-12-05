import Activities from './Activities';
import ActivityAudienceControls from './ActivityAudienceControls';
import type { ActivityResultAttemptCache } from './ActivityResultActions';
import PrivateWorkshop from './PrivateWorkshop';
import Workshop from './Workshop';
import WorkshopTools, { type WorkshopToolsProps } from './WorkshopTools';
import type { Point, Role } from './model';

export default function BoardWorkshop({ boardId, role, accountId, privateRevision, allowActivityAudience, activityAudienceOrganization, draftScope, attemptCache, getCenter, onInserted, tools }: {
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
}) {
  return <Workshop boardId={boardId} accountId={accountId} role={role}>
    {tools && <WorkshopTools {...tools}/>}
    <PrivateWorkshop boardId={boardId} accountId={accountId} revision={privateRevision} getCenter={getCenter}/>
    <Activities boardId={boardId} role={role} accountId={accountId} draftScope={draftScope} attemptCache={attemptCache}
      audienceControls={allowActivityAudience ? activeActivityId => <ActivityAudienceControls
        boardId={boardId} accountId={accountId} activeActivityId={activeActivityId} organization={activityAudienceOrganization}/> : undefined}
      getCenter={getCenter} onInserted={onInserted}/>
  </Workshop>;
}
