import { bpmnShapeKinds, bpmnShapeLabels, isBpmnShape } from './bpmn-shape';
import { isFigure } from './figure-shapes';
import type { DrawnShape } from './model';
import { t } from './i18n/text.ts';

export const shapeOptions: Record<DrawnShape, string> = {
  rectangle: t('Rectangle'), 'rounded-rectangle': t('Rectangle arrondi'), ellipse: t('Ellipse'), triangle: t('Triangle'),
  diamond: t('Losange'), hexagon: t('Hexagone'), star: t('Étoile'),
  parallelogram: t('Parallélogramme'), trapezoid: t('Trapèze'), pentagon: t('Pentagone'), chevron: t('Chevron'), octagon: t('Octogone'), 'block-arrow': t('Flèche pleine'),
  cylinder: t('Cylindre'), cloud: t('Nuage'),
  'bubble-round-left': t('Bulle ronde, pointe à gauche'), 'bubble-round-right': t('Bulle ronde, pointe à droite'),
  'bubble-square-left': t('Bulle carrée, pointe à gauche'), 'bubble-square-right': t('Bulle carrée, pointe à droite'),
  'bubble-thought-left': t('Bulle de pensée, à gauche'), 'bubble-thought-right': t('Bulle de pensée, à droite'),
  terminator: t('Début ou fin'), document: t('Document'), documents: t('Documents'), 'internal-storage': t('Stockage interne'), subprocess: t('Sous-programme'),
  'manual-operation': t('Opération manuelle'), 'manual-input': t('Saisie manuelle'), display: t('Affichage'), 'off-page': t('Renvoi de page'), delay: t('Délai'),
  or: t('Ou'), junction: t('Jonction'), merge: t('Fusion'), sort: t('Tri'), collate: t('Interclassement'), 'stored-data': t('Données stockées'), 'direct-data': t('Données en accès direct'),
  brackets: t('Crochets avec texte'), braces: t('Accolades avec texte'),
  'arrow-left': t('Flèche vers la gauche'), 'arrow-up': t('Flèche vers le haut'), 'arrow-down': t('Flèche vers le bas'), 'arrow-both': t('Flèche double'),
  'arrow-up-down': t('Flèche double verticale'), 'arrow-turn': t('Flèche coudée'), 'arrow-return': t('Flèche de retour'), 'arrow-tag': t('Étiquette fléchée'),
  ribbon: t('Ruban'), 'banner-wave': t('Bannière ondulée'), 'banner-notched': t('Bannière à encoches'),
  ...bpmnShapeLabels,
};

const bubbles: DrawnShape[] = ['bubble-round-left', 'bubble-round-right', 'bubble-square-left', 'bubble-square-right', 'bubble-thought-left', 'bubble-thought-right'];
export const shapeGroups: { label: string; values: DrawnShape[] }[] = [
  { label: t('Formes'), values: ['ellipse', 'rectangle', 'triangle', 'diamond', 'rounded-rectangle', 'pentagon', 'hexagon', 'octagon', 'star', 'parallelogram', 'cylinder', 'cloud'] },
  { label: t('Organigramme'), values: ['terminator', 'document', 'documents', 'internal-storage', 'subprocess', 'trapezoid', 'manual-operation', 'manual-input', 'display', 'off-page',
    'delay', 'or', 'junction', 'merge', 'sort', 'collate', 'stored-data', 'direct-data', 'brackets', 'braces'] },
  { label: t('Bulles, flèches et bannières'), values: [...bubbles, 'block-arrow', 'arrow-left', 'arrow-up', 'arrow-down', 'arrow-both', 'arrow-up-down', 'arrow-turn', 'arrow-return',
    'chevron', 'arrow-tag', 'ribbon', 'banner-wave', 'banner-notched'] },
  { label: t('Processus BPMN'), values: [...bpmnShapeKinds] },
];

export type ShapeChoice = { shape: DrawnShape; label: string; w: number; h: number };

const choice = (shape: DrawnShape, w: number, h: number, label = shapeOptions[shape]): ShapeChoice => ({ shape, label, w, h });
const bpmnSize = (shape: DrawnShape): [number, number] => shape === 'bpmn-task' || shape === 'bpmn-user-task' ? [160, 96] : [88, 88];

/** Formes du panneau de création, avec une taille de départ adaptée à chacune. */
export const shapeSections: { id: string; label: string; choices: ShapeChoice[] }[] = [
  { id: 'shapes', label: t('Formes'), choices: [
    choice('ellipse', 128, 128, t('Cercle')), choice('rectangle', 128, 128, t('Carré')), choice('triangle', 136, 120), choice('diamond', 136, 136),
    choice('rounded-rectangle', 184, 104), choice('pentagon', 136, 130), choice('hexagon', 152, 128), choice('octagon', 128, 128),
    choice('star', 136, 132), choice('parallelogram', 176, 104), choice('cylinder', 120, 136), choice('cloud', 176, 120),
  ] },
  { id: 'flowchart', label: t('Organigramme'), choices: [
    choice('rectangle', 184, 104, t('Processus')), choice('diamond', 160, 128, t('Décision')), choice('terminator', 176, 72),
    choice('parallelogram', 184, 104, t('Entrée ou sortie')), choice('document', 176, 112), choice('documents', 176, 120),
    choice('cylinder', 120, 136, t('Base de données')), choice('direct-data', 176, 96), choice('stored-data', 176, 96), choice('internal-storage', 144, 128),
    choice('subprocess', 184, 104), choice('manual-operation', 176, 96), choice('manual-input', 176, 104), choice('hexagon', 176, 104, t('Préparation')),
    choice('display', 184, 104), choice('delay', 160, 104), choice('ellipse', 72, 72, t('Connecteur')), choice('off-page', 96, 104),
    choice('or', 88, 88), choice('junction', 88, 88), choice('merge', 128, 112), choice('triangle', 128, 112, t('Extraction')), choice('sort', 128, 128),
    choice('collate', 96, 112), choice('brackets', 184, 104), choice('braces', 192, 112),
  ] },
  { id: 'bubbles', label: t('Bulles, flèches et bannières'), choices: [
    choice('bubble-round-left', 168, 136), choice('bubble-round-right', 168, 136), choice('bubble-square-left', 184, 128),
    choice('bubble-square-right', 184, 128), choice('bubble-thought-left', 176, 144), choice('bubble-thought-right', 176, 144),
    choice('block-arrow', 160, 96), choice('arrow-left', 160, 96), choice('arrow-up', 96, 160), choice('arrow-down', 96, 160),
    choice('arrow-both', 184, 96), choice('arrow-up-down', 96, 184), choice('arrow-turn', 144, 136), choice('arrow-return', 144, 144),
    choice('chevron', 160, 96), choice('arrow-tag', 176, 88), choice('ribbon', 232, 88), choice('banner-wave', 200, 112), choice('banner-notched', 216, 80),
  ] },
  { id: 'bpmn', label: t('Processus BPMN'), choices: bpmnShapeKinds.map(shape => choice(shape, ...bpmnSize(shape))) },
];

/** Sans les silhouettes, quand le serveur ne les annonce pas. */
export const offeredShapes = <Shape extends DrawnShape | { shape: DrawnShape }>(shapes: readonly Shape[], figures: boolean) =>
  figures ? shapes : shapes.filter(entry => !isFigure(typeof entry === 'string' ? entry : entry.shape));

export { isBpmnShape };
