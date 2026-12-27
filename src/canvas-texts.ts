import type { CanvasPlacementKind } from './model';
import { lockQuantity } from './facilitation/lock-plan';
import { plural, t } from './i18n/text.ts';

/** Refus de poser un objet : une phrase entière par objet, car l’article et l’accord changent d’une langue à l’autre. */
export const finishBeforeAdding: Readonly<Record<CanvasPlacementKind, string>> = {
  heading: t('Terminez la saisie en cours avant d’ajouter le titre.'),
  paragraph: t('Terminez la saisie en cours avant d’ajouter le paragraphe.'),
  rect: t('Terminez la saisie en cours avant d’ajouter le rectangle.'),
  ellipse: t('Terminez la saisie en cours avant d’ajouter l’ellipse.'),
  line: t('Terminez la saisie en cours avant d’ajouter la ligne.'),
  connector: t('Terminez la saisie en cours avant d’ajouter le connecteur.'),
  frame: t('Terminez la saisie en cours avant d’ajouter la zone libre.'),
};
export const chooseVisiblePoint: Readonly<Record<CanvasPlacementKind, string>> = {
  heading: t('Choisissez un point dans la zone visible pour ajouter le titre.'),
  paragraph: t('Choisissez un point dans la zone visible pour ajouter le paragraphe.'),
  rect: t('Choisissez un point dans la zone visible pour ajouter le rectangle.'),
  ellipse: t('Choisissez un point dans la zone visible pour ajouter l’ellipse.'),
  line: t('Choisissez un point dans la zone visible pour ajouter la ligne.'),
  connector: t('Choisissez un point dans la zone visible pour ajouter le connecteur.'),
  frame: t('Choisissez un point dans la zone visible pour ajouter la zone libre.'),
};

const lockLabels = {
  text: [t('Verrouiller le texte'), t('Déverrouiller le texte')],
  shape: [t('Verrouiller la forme'), t('Déverrouiller la forme')],
  object: [t('Verrouiller l’objet'), t('Déverrouiller l’objet')],
  frame: [t('Verrouiller la zone'), t('Déverrouiller la zone')],
  sticky: [t('Verrouiller le post-it'), t('Déverrouiller le post-it')],
  notes: [t('Verrouiller les post-it'), t('Déverrouiller les post-it')],
  selection: [t('Verrouiller la sélection'), t('Déverrouiller la sélection')],
} as const;
/** Commande qui change le verrou : `locked` dit l’état actuel. */
export const lockCommandLabel = (target: keyof typeof lockLabels, locked: boolean) => lockLabels[target][locked ? 1 : 0];

/** Bilan d’un verrouillage de plusieurs objets. */
export const lockedCount = (count: number, locked: boolean) => locked
  ? plural(count, '{objects} verrouillé.', '{objects} verrouillés.', { objects: lockQuantity(count) })
  : plural(count, '{objects} déverrouillé.', '{objects} déverrouillés.', { objects: lockQuantity(count) });
export const partlyLocked = (done: number, total: number, locked: boolean) => locked
  ? t('{done} sur {objects} verrouillés : relancez la commande pour le reste.', { done, objects: lockQuantity(total) })
  : t('{done} sur {objects} déverrouillés : relancez la commande pour le reste.', { done, objects: lockQuantity(total) });
