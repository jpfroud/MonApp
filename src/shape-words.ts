import type { ShapeKind } from './model';

/** Autres noms d’une forme, en français et en anglais : la recherche les lit, l’écran ne les montre pas. */
export const shapeWords: Partial<Record<ShapeKind, string>> = {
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
};

export const connectorWords = 'connecteur liaison lien relier trait ligne connector line link';
export const arrowWords = 'flèche arrow';
