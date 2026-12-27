import { followCopies, rebuilt } from '../history-copies.ts';
import type { PictogramSeries } from '../pictogram-history';

/** Objets revenus, chacun avec la révision de sa création quand cette page l’a vue passer. */
type Returned = ReadonlyMap<string, number | undefined>;
type FollowedStep = { redo: readonly object[]; richCell?: object; richSelection?: { kind: string }; pictogramSeries?: PictogramSeries };

/** Jusqu’où un geste avait vu le tableau : il l’a vu depuis ce retour. Une seule révision vaut pour tout un lot, objets restés en place compris. */
const sightings = new Set(['observedRevision', 'originRevision', 'sourceRevision', 'expectedDocumentRevision', 'expectedPrototypeRevision']);
/** La création précise que vise un geste. */
const aims = new Set(['generation', 'expectedCreatedRevision']);

const mentions = (value: unknown, returned: Returned): boolean => typeof value === 'string' ? returned.has(value)
  : value !== null && typeof value === 'object' && Object.values(value).some(item => mentions(item, returned));

/** Ce que la page sait d’un contenu qui vient de revenir : la création de chaque objet, et le repère commun aux couleurs de chaque icône. */
export type ReturnedContent = { created: ReadonlyMap<string, number>; series: ReadonlyMap<string, PictogramSeries> };

/** Le même geste, à jour du retour de ses objets. `target` : création de l’objet que désigne la partie lue. */
function renewed(value: unknown, returned: Returned, revision: number, target?: number): unknown {
  if (value === null || typeof value !== 'object') return value;
  const { objectId, id } = value as { objectId?: string; id?: string };
  const named = objectId ?? id;
  const creation = named === undefined ? target : returned.get(named);
  return rebuilt(value, (item, key) => typeof item !== 'number' ? renewed(item, returned, revision, creation)
    : sightings.has(key) ? revision : aims.has(key) ? creation ?? item : item);
}

/** Les objets d’un geste qui ne reviennent pas, et depuis quand il n’a plus regardé le tableau. */
function stayed(step: object, returned: Returned) {
  const ids = new Set<string>();
  let since = Infinity;
  const read = (value: unknown, key = '') => {
    if (typeof value === 'string' && (key === 'objectId' || key === 'id') && !returned.has(value)) ids.add(value);
    else if (typeof value === 'number' && (sightings.has(key) || key === 'afterRevision')) since = Math.min(since, value);
    else if (value !== null && typeof value === 'object') for (const [name, item] of Object.entries(value)) read(item, name);
  };
  read(step);
  return { ids, since };
}

/**
 * Les gestes qu’il reste à rétablir visent un contenu qui vient de revenir : sous ses nouveaux identifiants s’il en a reçu, et depuis
 * son retour. Sans cela, le serveur croirait une rotation, une cellule ou une couleur destinée au contenu retiré.
 */
export function followPlacement<Step extends FollowedStep>(steps: Step[], objects: readonly { id: string }[],
  { created, series }: ReturnedContent, revision: number, copies?: ReadonlyMap<string, string>,
  pile: 'undo' | 'redo' = 'redo', touched?: (ids: ReadonlySet<string>, since: number) => boolean): Step[] {
  const returned = new Map(objects.map(({ id }) => [id, created.get(id)]));
  return (copies ? followCopies(steps, copies) : steps).map(step => {
    // Une autre pose ne garde aucune révision, et son contenu peut peser plusieurs mégaoctets.
    if ('scenePlacement' in step || !mentions(step, returned)) return step;
    // Quelqu’un d’autre a changé un objet resté en place : une révision plus récente cacherait son geste au serveur.
    const others = touched && stayed(step, returned);
    if (others && others.ids.size && others.since !== Infinity && touched(others.ids, others.since)) return step;
    const [first] = step.redo as { objectId?: string }[];
    return { ...renewed(step, returned, revision) as Step,
      // La révision de ces gestes leur sert aussi de preuve. Une suppression à annuler garde la sienne : elle dit où retrouver ce qu’elle a retiré.
      ...((step.richCell || step.richSelection?.kind === (pile === 'undo' ? 'create' : 'delete')) && { afterRevision: revision }),
      ...(step.pictogramSeries && { pictogramSeries: series.get(first?.objectId ?? '') ?? step.pictogramSeries }) };
  });
}
