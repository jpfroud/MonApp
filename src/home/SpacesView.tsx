import { Building2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { OwnershipOffer } from '../admin/Administrators';
import { accountRequest } from '../admin/shared';
import { administers, spaceInitial, spaceRoleLabels, type Organization, type SuspendedSpace } from './home-data';
import JoinableSpaces from './JoinableSpaces';
import SuspendedSpaces from './SuspendedSpaces';
import { ApiError, organizationsPath } from './workspace-api';

type Numbers = { members: { total: number }; boards: { active: number } };
type Reading = Numbers | { error: string; proof: boolean };
const plural = (value: number, one: string, many: string) => `${value} ${value < 2 ? one : many}`;

/** Les nombres des seuls espaces que l’on administre, chacun lu à part : un refus dans l’un laisse les autres intacts. */
function useNumbers(ids: string, accountId: string) {
  const [readings, setReadings] = useState<ReadonlyMap<string, Reading>>(new Map());
  useEffect(() => {
    const controller = new AbortController();
    setReadings(new Map());
    for (const id of ids.split(' ').filter(Boolean)) {
      const store = (reading: Reading) => { if (!controller.signal.aborted) setReadings(current => new Map(current).set(id, reading)); };
      accountRequest(accountId)<{ overview?: Numbers }>(`${organizationsPath}/${encodeURIComponent(id)}/overview`, controller.signal)
        .then(({ overview }) => store(overview ?? { error: 'Nombres indisponibles', proof: false }))
        .catch((failure: unknown) => {
          const proof = failure instanceof ApiError && failure.code === 'organization_sso_required';
          store({ error: proof ? 'Vérifiez votre identité pour voir ses nombres' : 'Nombres indisponibles', proof });
        });
    }
    return () => controller.abort();
  }, [ids, accountId]);
  return readings;
}

/** Tous ses espaces de travail : ce que l’on y est, et de quoi y entrer, les administrer ou les quitter. */
export default function SpacesView({ organizations, suspended, accountId, open, create, manage, leave, changed, verifyIdentity }: {
  create: (trigger: HTMLButtonElement) => void;
  organizations: readonly Organization[]; suspended: readonly SuspendedSpace[]; accountId: string; open: (organization: Organization) => void; manage: (organization: Organization) => void;
  leave: (organization: Organization, trigger: HTMLButtonElement) => void; changed: () => void; verifyIdentity?: (trigger: HTMLButtonElement) => void;
}) {
  const readings = useNumbers(organizations.filter(administers).map(({ id }) => id).join(' '), accountId);
  const proof = [...readings.values()].some(reading => 'proof' in reading && reading.proof);
  return <>
    {proof && verifyIdentity && <button type="button" className="button button-secondary spaces-verify" onClick={event => verifyIdentity(event.currentTarget)}>Vérifier mon identité</button>}
    {!organizations.length && !suspended.length && <div className="library-empty"><span className="empty-icon" aria-hidden="true"><Building2 size={30}/></span><h2>Aucun espace pour l’instant</h2>
      <p>Un espace de travail réunit une équipe, ses salons et ses tableaux.</p>
      <button type="button" className="button button-primary" onClick={event => create(event.currentTarget)}>Créer un espace</button></div>}
    {organizations.length > 0 && <ul className="spaces-list" aria-label="Mes espaces">{organizations.map(organization => {
      const { id, name, role } = organization;
      const reading = readings.get(id);
      return <li key={id}>
        <i aria-hidden="true">{spaceInitial(name)}</i>
        <div><h2><bdi>{name}</bdi></h2>
          <p>{spaceRoleLabels[role]}{administers(organization) && <> · {!reading ? 'Lecture…' : 'error' in reading ? reading.error
            : `${plural(reading.members.total, 'membre', 'membres')} · ${plural(reading.boards.active, 'tableau', 'tableaux')}`}</>}</p>
          {organization.administrators && <OwnershipOffer organization={organization} accountId={accountId} changed={changed}/>}</div>
        <span><button type="button" className="button button-secondary" aria-label={`Ouvrir ${name}`} onClick={() => open(organization)}>Ouvrir</button>
          {administers(organization) && <button type="button" className="button button-secondary" aria-label={`Gérer ${name}`} onClick={() => manage(organization)}>Gérer</button>}
          {role !== 'owner' && <button type="button" className="button button-secondary" aria-label={`Quitter ${name}`} onClick={event => leave(organization, event.currentTarget)}>Quitter</button>}</span>
      </li>;
    })}</ul>}
    <SuspendedSpaces spaces={suspended} accountId={accountId} changed={changed}/>
    <JoinableSpaces key={accountId} accountId={accountId} changed={changed}/>
  </>;
}
