import type { DrawnShape } from './model';

/** Autres noms d’une forme, en français et en anglais : la recherche les lit, l’écran ne les montre pas. */
export const shapeWords: Partial<Record<DrawnShape, string>> = {
  rectangle: 'carré rectangle square cadre boîte box',
  'rounded-rectangle': 'rectangle arrondi rounded rectangle square carré bouton button pilule pill',
  ellipse: 'cercle rond ellipse ovale circle oval round disque',
  triangle: 'triangle pyramide pyramid',
  diamond: 'losange diamond rhombus décision',
  hexagon: 'hexagone hexagon',
  star: 'étoile star',
  parallelogram: 'parallélogramme parallelogram',
  trapezoid: 'trapèze trapezoid trapezium',
  pentagon: 'pentagone pentagon',
  chevron: 'chevron étape step flèche arrow',
  octagon: 'octogone octagon stop',
  'block-arrow': 'flèche pleine block arrow',
  cylinder: 'cylindre cylinder base de données database stockage disque',
  cloud: 'nuage cloud',
  'bubble-round-left': 'bulle bd dialogue parole ronde speech bubble callout',
  'bubble-round-right': 'bulle bd dialogue parole ronde speech bubble callout',
  'bubble-square-left': 'bulle bd dialogue parole carrée speech bubble callout',
  'bubble-square-right': 'bulle bd dialogue parole carrée speech bubble callout',
  'bubble-thought-left': 'bulle bd pensée idée nuage thought bubble cloud',
  'bubble-thought-right': 'bulle bd pensée idée nuage thought bubble cloud',
};

export const connectorWords = 'connecteur liaison lien relier trait ligne connector line link';
export const arrowWords = 'flèche arrow';
