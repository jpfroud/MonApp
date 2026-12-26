import Activities from './Activities';
import ActivityAudienceControls from './ActivityAudienceControls';
import type { ActivityResultAttemptCache } from './ActivityResultActions';
import Workshop from './Workshop';
import type { Point, Role } from './model';
import { workshopTitles, type WorkshopSection } from './workshop-sections';

/** Un seul outil d’animation à la fois : celui choisi dans le menu « Animer ». */
export default function BoardWorkshop({ section, boardId, role, facilitator, shared, accountId, allowActivityAudience, activityAudienceOrganization, draftScope, attemptCache, getCenter, onInserted }: {
  section: WorkshopSection;
  boardId: string;
  role: Role;
  facilitator: boolean;
  /** Le serveur partage l’animation entre plusieurs personnes. */
  shared: boolean;
  accountId: string;
  allowActivityAudience: boolean;
  activityAudienceOrganization: boolean;
  draftScope?: string;
  attemptCache: ActivityResultAttemptCache;
  getCenter: () => Point;
  onInserted: (ids: string[]) => void;
}) {
  if (section === 'vote') return <Workshop boardId={boardId} accountId={accountId} facilitator={facilitator} shared={shared}/>;
  return <div className="workshop" role="group" aria-label={workshopTitles[section]}>
    {section === 'activities' && <Activities boardId={boardId} role={role} accountId={accountId} draftScope={draftScope} attemptCache={attemptCache}
      audienceControls={allowActivityAudience ? activeActivityId => <ActivityAudienceControls
        boardId={boardId} accountId={accountId} activeActivityId={activeActivityId} organization={activityAudienceOrganization}/> : undefined}
      getCenter={getCenter} onInserted={onInserted}/>}
  </div>;
}
