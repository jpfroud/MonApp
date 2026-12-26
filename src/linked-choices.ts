import type { ConnectorDrop } from '../server/connected-shape.mjs';
import { memberShapeStyle } from './canvas-object-style';
import { shapeFields } from './figure-shapes';
import type { BoardObject } from './model';
import { offeredShapes, shapeOptions, shapeSections, type ShapeChoice } from './shape-options';
import { defaultStickyColor, stickySize } from './sticky-appearance';
import { t } from './i18n/text.ts';

/** Ce que la commande atomique du serveur sait poser au bout d’une flèche. */
const dropTargets: ReadonlySet<unknown> = new Set(['same', 'sticky', 'rect', 'ellipse']);
export const isDropTarget = (choice: LinkedChoice): choice is ConnectorDrop['target'] => dropTargets.has(choice);

export type LinkedChoice = ConnectorDrop['target'] | ShapeChoice | 'sticky-rectangle' | 'sticky-round';

export const linkedStickies = [['sticky', t('Post-it')], ['sticky-rectangle', t('Post-it rectangulaire')], ['sticky-round', t('Post-it rond')]] as const;
export const plainShapes = [['rect', shapeOptions.rectangle], ['ellipse', shapeOptions.ellipse]] as const;

/** Les formes du volet « Formes et connecteurs », sans les deux déjà en tête ni les doublons de l’organigramme. */
export function linkedShapes(figures: boolean): ShapeChoice[] {
  const seen = new Set(['ellipse', 'rectangle']);
  return shapeSections.filter(({ id }) => id !== 'bpmn').flatMap(({ choices }) => offeredShapes(choices, figures))
    .filter(({ shape }) => !seen.has(shape) && seen.add(shape)).map(choice => ({ ...choice, label: shapeOptions[choice.shape] }));
}

/** L’objet neuf de ce choix ; sa place se décide ensuite. */
export function linkedChoiceObject(choice: Exclude<LinkedChoice, 'same'>): BoardObject {
  const base = { id: crypto.randomUUID(), x: 0, y: 0, text: '' };
  switch (choice) {
    case 'sticky': return { ...base, type: 'sticky', ...stickySize('square', 'original'), color: defaultStickyColor };
    case 'sticky-rectangle': return { ...base, type: 'sticky', ...stickySize('rectangle', 'original'), color: defaultStickyColor };
    case 'sticky-round': return { ...base, type: 'sticky', ...stickySize('round', 'original'), shape: 'ellipse', color: defaultStickyColor };
    case 'rect': return { ...base, type: 'rect', shape: 'rectangle', w: 184, h: 104, ...memberShapeStyle };
    case 'ellipse': return { ...base, type: 'ellipse', shape: 'ellipse', w: 128, h: 128, ...memberShapeStyle };
    default: return { ...base, type: 'rect', ...shapeFields(choice.shape, {}) as Pick<BoardObject, 'shape' | 'figure'>, w: choice.w, h: choice.h, ...memberShapeStyle };
  }
}
