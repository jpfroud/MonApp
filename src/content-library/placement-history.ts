import { followCopies, rebuilt } from '../history-copies.ts';

/** Objets revenus, chacun avec la révision de sa création quand cette page l’a vue passer. */
type Returned = ReadonlyMap<string, number | undefined>;

/** Jusqu’où un geste avait vu ses objets : il les a vus depuis leur retour. */
const sightings = new Set(['observedRevision', 'originRevision', 'sourceRevision', 'expectedDocumentRevision', 'expectedPrototypeRevision']);
/** La création précise que vise un geste. */
const aims = new Set(['generation', 'expectedCreatedRevision']);

const mentions = (value: unknown, returned: Returned): boolean => typeof value === 'string' ? returned.has(value)
  : value !== null && typeof value === 'object' && Object.values(value).some(item => mentions(item, returned));

/** Le même geste, à jour du retour de ses objets. `target` : création de l’objet que désigne la partie lue. */
function renewed(value: unknown, returned: Returned, revision: number, target?: number): unknown {
  if (value === null || typeof value !== 'object') return value;
  const { objectId, id } = value as { objectId?: string; id?: string };
  // Un geste touche parfois aussi des objets restés en place : ce qui ne concerne qu’eux garde ses preuves.
  if (objectId !== undefined && !mentions(value, returned)) return value;
  const named = objectId ?? id;
  const creation = named === undefined ? target : returned.get(named);
  return rebuilt(value, (item, key) => typeof item !== 'number' ? renewed(item, returned, revision, creation)
    : sightings.has(key) ? revision : aims.has(key) ? creation ?? item : item);
}

/**
 * Les gestes qu’il reste à rétablir visent un contenu qui vient de revenir : sous ses nouveaux identifiants s’il en a reçu, et depuis
 * son retour. Sans cela, le serveur croirait une rotation, une cellule ou une couleur destinée au contenu retiré.
 */
export function followPlacement<Step extends object & { richCell?: object; pictogramSeries?: object }>(steps: Step[], objects: readonly { id: string }[],
  created: ReadonlyMap<string, number>, revision: number, copies: ReadonlyMap<string, string> = new Map()): Step[] {
  const returned = new Map(objects.map(({ id }) => [id, created.get(id)]));
  // Les couleurs successives d’une même icône partagent un seul repère.
  const series = new Map(steps.flatMap(({ pictogramSeries }) => pictogramSeries ? [[pictogramSeries, { ...pictogramSeries, revision }]] : []));
  return followCopies(steps, copies).map(step => {
    // Une autre pose ne garde aucune révision, et son contenu peut peser plusieurs mégaoctets.
    if ('scenePlacement' in step || !mentions(step, returned)) return step;
    return { ...renewed(step, returned, revision) as Step, ...(step.richCell && { afterRevision: revision }),
      ...(step.pictogramSeries && { pictogramSeries: series.get(step.pictogramSeries) }) };
  });
}
