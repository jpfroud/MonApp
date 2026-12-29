import type { BoardObject } from '../model';
import type { PlanStep } from '../board-export/plan-pages';
import { concealCovered, coveredView } from '../../server/outline-covered-view.mjs';
import { t } from '../i18n/text.ts';
import type { OutlineCover } from './covers.ts';
import { readHiddenSteps } from './step-label.ts';

/**
 * Ce qu’un export montre du tableau. Qui peut révéler une étape masquée l’obtient avec son contenu ; pour les autres, un rideau
 * tient sa place, et rien n’en sort : ni texte, ni image, ni lien, ni titre d’étape.
 */
export function exportView(scene: BoardObject[], covers: readonly OutlineCover[] | undefined, reveals: boolean) {
  const { hidden } = coveredView(scene, covers);
  const closed = hidden.size > 0 && !reveals;
  const whole = closed ? concealCovered(scene, covers) : undefined;
  const label = t('Étape masquée');
  const objects = whole ? readHiddenSteps(whole.objects) : scene;
  /** La même suite, où une étape masquée porte le nom de son rideau ; ce qu’un autre rideau couvre déjà disparaît. */
  const renamed = <Item extends { id: string }>(items: readonly Item[], curtain: (item: Item, id: string) => Item) => !whole ? [...items] : items.flatMap(item => {
    const name = whole.names.get(item.id);
    return name ? [curtain(item, name)] : hidden.has(item.id) ? [] : [item];
  });
  return {
    objects,
    /** Des étapes sont masquées, que cette personne en obtienne le contenu ou non. */
    covered: hidden.size > 0,
    /** Une partie du tableau, avec les rideaux des étapes qu’elle contient. */
    part: (chosen: BoardObject[]) => whole ? readHiddenSteps(concealCovered(chosen, covers, scene).objects) : chosen,
    steps: (steps: readonly PlanStep[]) => renamed(steps, (_, id) => ({ id, title: label })),
    frames: <Item extends { id: string }>(frames: readonly Item[]) => renamed(frames, (frame, id) => ({ ...frame, id })),
  };
}
