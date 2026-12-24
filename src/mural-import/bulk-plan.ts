import { locale, t } from '../i18n/text.ts';
/** Répartition d’un import en masse : quel tableau va dans quel salon, et ce qui l’empêche de partir. Calculs seulement. */
export type PlanSpace = { id: string; name: string; boards: number; people: number; /** Empreinte des personnes et de leurs rôles. */ access: string };
export type PlanMural = { id: string; state: 'new' | 'imported' | 'changed' | 'archived'; owner: { id: string; name: string } | null };
export type PlanPass = { id: string; startedAt: string; boards: number; untouched: number };
export type ServerPlan = { murals: PlanMural[]; spaces: PlanSpace[]; activeBoards: number; passes: PlanPass[] };
/** `new:<nom>` crée un salon, un identifiant en désigne un, `none` range sans salon, `skip` laisse de côté. */
export type Destination = `new:${string}` | 'none' | 'skip' | (string & {});
export type Group = { key: string; name: string; apart: boolean; muralIds: string[] };

export const apartName = t('Mural · propriétaire inconnu');
// hors traduction : un import précédent, fait dans une autre langue, a pu nommer ce salon.
const apartNames = ['Mural · propriétaire inconnu', 'Mural · unknown owner'];
export const bulkLimits = { boards: 200, spaces: 20, boardsPerSpace: 100 };

/** Un groupe par salon de Mural, plus un groupe à part pour les tableaux dont personne n’a de compte ici. */
export function groupMurals(items: readonly { id: string; room: { key: string; name: string }; owner: PlanMural['owner'] }[]): Group[] {
  const groups = new Map<string, Group>();
  for (const { id, room, owner } of items) {
    const key = owner ? room.key : '';
    if (!groups.has(key)) groups.set(key, { key, name: owner ? room.name : apartName, apart: !owner, muralIds: [] });
    groups.get(key)!.muralIds.push(id);
  }
  return [...groups.values()].sort((left, right) => Number(left.apart) - Number(right.apart) || left.name.localeCompare(right.name, locale));
}

/** Choix proposé : un salon du même nom s’il ne montre rien à personne, sinon un nouveau salon, dont le nom est libre. */
export function defaultDestinations(groups: readonly Group[], spaces: readonly PlanSpace[]): Map<string, Destination> {
  const taken = new Map(spaces.map(space => [space.name.toLocaleLowerCase(locale), space]));
  const chosen = new Set<string>();
  return new Map(groups.map(group => {
    for (let rank = 1; ; rank += 1) {
      const name = rank === 1 ? group.name : `${group.name} (Mural${rank === 2 ? '' : ` ${rank - 1}`})`;
      const key = name.toLocaleLowerCase(locale);
      if (chosen.has(key)) continue;
      const space = taken.get(key) ?? (group.apart && rank === 1 ? apartNames.map(other => taken.get(other.toLocaleLowerCase(locale))).find(Boolean) : undefined);
      if (space && space.people > 0) continue;
      chosen.add(key);
      return [group.key, space ? space.id : `new:${name}`];
    }
  }));
}

/** Raisons de ne pas lancer l’import, à lire par la personne. */
export function planProblems(groups: readonly Group[], destinations: ReadonlyMap<string, Destination>, plan: Pick<ServerPlan, 'spaces' | 'activeBoards'>): string[] {
  const chosen = groups.map(group => ({ group, to: destinations.get(group.key) ?? 'skip' })).filter(({ to }) => to !== 'skip');
  const total = chosen.reduce((sum, { group }) => sum + group.muralIds.length, 0);
  const free = Math.max(0, bulkLimits.boards - plan.activeBoards);
  const problems: string[] = [];
  if (total > free) problems.push(t('L’espace accepte {boards} tableaux actifs : il reste {free} places pour {total} tableaux. Laissez des salons de côté, ou répartissez-les entre plusieurs espaces.', { boards: bulkLimits.boards, free, total }));
  const created = chosen.filter(({ to }) => to.startsWith('new:')).length;
  const freeSpaces = Math.max(0, bulkLimits.spaces - plan.spaces.length);
  if (created > freeSpaces) problems.push(t('L’espace accepte {spaces} salons : il en reste {freeSpaces} à créer, et {created} sont prévus.', { spaces: bulkLimits.spaces, freeSpaces, created }));
  const filled = new Map<string, number>();
  for (const { group, to } of chosen) if (to !== 'none') filled.set(to, (filled.get(to) ?? plan.spaces.find(({ id }) => id === to)?.boards ?? 0) + group.muralIds.length);
  for (const [to, count] of filled) {
    if (count > bulkLimits.boardsPerSpace) problems.push(t('« {name} » aurait {count} tableaux, pour {limit} au plus : choisissez « Sans salon » ou laissez-le de côté.', {
      name: to.startsWith('new:') ? to.slice(4) : plan.spaces.find(({ id }) => id === to)?.name ?? t('Salon'), count, limit: bulkLimits.boardsPerSpace }));
  }
  return problems;
}
