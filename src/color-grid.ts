import { canonicalFillColor } from './canvas-object-style.ts';

export type ColorSwatch = { value: string; label: string };

/** Teintes d’une ligne à l’autre, de la plus douce à la plus dense : une seule grille pour les fonds, les traits et le texte. */
export const colorColumns = 8;
export const colorGrid: readonly ColorSwatch[] = [
  { value: '#ffffff', label: 'Blanc' }, { value: '#efe8d6', label: 'Lin' }, { value: '#eef1f4', label: 'Brume' }, { value: '#c9d3e1', label: 'Gris' },
  { value: '#a3aebb', label: 'Gris acier' }, { value: '#7b8794', label: 'Gris moyen' }, { value: '#33404b', label: 'Ardoise' }, { value: '#12181e', label: 'Noir' },

  { value: '#f9e1a9', label: 'Sable' }, { value: '#ffe0cf', label: 'Pêche' }, { value: '#e7c7af', label: 'Argile' }, { value: '#f5c8d3', label: 'Rose' },
  { value: '#e9c4f4', label: 'Lavande' }, { value: '#cbdcfa', label: 'Bleu' }, { value: '#bde9e1', label: 'Menthe' }, { value: '#e1ecb3', label: 'Citron' },

  { value: '#fff1a5', label: 'Jaune' }, { value: '#ffc89b', label: 'Abricot' }, { value: '#f6a99d', label: 'Corail' }, { value: '#f5b5e3', label: 'Pivoine' },
  { value: '#d8d2fc', label: 'Lilas' }, { value: '#b7e5f4', label: 'Glacier' }, { value: '#9eddd7', label: 'Turquoise' }, { value: '#bde4ae', label: 'Pistache' },

  { value: '#e3dc9b', label: 'Olive claire' }, { value: '#f5d18c', label: 'Ocre clair' }, { value: '#ef9f8b', label: 'Saumon' }, { value: '#efa9c4', label: 'Framboise' },
  { value: '#c3b1ec', label: 'Glycine' }, { value: '#b7c2ef', label: 'Iris' }, { value: '#93cfe0', label: 'Lagon' }, { value: '#c5d6b7', label: 'Sauge' },

  { value: '#f2b61f', label: 'Or' }, { value: '#ee7a2f', label: 'Orange' }, { value: '#d9413b', label: 'Rouge' }, { value: '#d6478f', label: 'Fuchsia' },
  { value: '#7b52d3', label: 'Violet' }, { value: '#2f66e8', label: 'Bleu roi' }, { value: '#139a9a', label: 'Sarcelle' }, { value: '#2f9e5b', label: 'Vert' },

  { value: '#8a6414', label: 'Bronze' }, { value: '#8a5a3c', label: 'Brun' }, { value: '#8b2938', label: 'Grenat' }, { value: '#8a2459', label: 'Prune' },
  { value: '#4a2f91', label: 'Indigo' }, { value: '#174b86', label: 'Marine' }, { value: '#075957', label: 'Pétrole' }, { value: '#1f5c38', label: 'Sapin' },
];

export function gridColorName(value: string) {
  const color = canonicalFillColor(value);
  return colorGrid.find(swatch => swatch.value === color)?.label;
}
