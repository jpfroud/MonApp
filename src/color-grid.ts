import { canonicalFillColor } from './canvas-object-style.ts';
import { t } from './i18n/text.ts';

export type ColorSwatch = { value: string; label: string };

/** Teintes d’une ligne à l’autre, de la plus douce à la plus dense : une seule grille pour les fonds, les traits et le texte. */
export const colorColumns = 8;
export const colorGrid: readonly ColorSwatch[] = [
  { value: '#ffffff', label: t('Blanc') }, { value: '#efe8d6', label: t('Lin') }, { value: '#eef1f4', label: t('Brume') }, { value: '#c9d3e1', label: t('Gris') },
  { value: '#a3aebb', label: t('Gris acier') }, { value: '#7b8794', label: t('Gris moyen') }, { value: '#33404b', label: t('Ardoise') }, { value: '#12181e', label: t('Noir') },

  { value: '#f9e1a9', label: t('Sable') }, { value: '#ffe0cf', label: t('Pêche') }, { value: '#e7c7af', label: t('Argile') }, { value: '#f5c8d3', label: t('Rose') },
  { value: '#e9c4f4', label: t('Lavande') }, { value: '#cbdcfa', label: t('Bleu') }, { value: '#bde9e1', label: t('Menthe') }, { value: '#e1ecb3', label: t('Citron') },

  { value: '#fff1a5', label: t('Jaune') }, { value: '#ffc89b', label: t('Abricot') }, { value: '#f6a99d', label: t('Corail') }, { value: '#f5b5e3', label: t('Pivoine') },
  { value: '#d8d2fc', label: t('Lilas') }, { value: '#b7e5f4', label: t('Glacier') }, { value: '#9eddd7', label: t('Turquoise') }, { value: '#bde4ae', label: t('Pistache') },

  { value: '#e3dc9b', label: t('Olive claire') }, { value: '#f5d18c', label: t('Ocre clair') }, { value: '#ef9f8b', label: t('Saumon') }, { value: '#efa9c4', label: t('Framboise') },
  { value: '#c3b1ec', label: t('Glycine') }, { value: '#b7c2ef', label: t('Iris') }, { value: '#93cfe0', label: t('Lagon') }, { value: '#c5d6b7', label: t('Sauge') },

  { value: '#f2b61f', label: t('Or') }, { value: '#ee7a2f', label: t('Orange') }, { value: '#d9413b', label: t('Rouge') }, { value: '#d6478f', label: t('Fuchsia') },
  { value: '#7b52d3', label: t('Violet') }, { value: '#2f66e8', label: t('Bleu roi') }, { value: '#139a9a', label: t('Sarcelle') }, { value: '#2f9e5b', label: t('Vert') },

  { value: '#8a6414', label: t('Bronze') }, { value: '#8a5a3c', label: t('Brun') }, { value: '#8b2938', label: t('Grenat') }, { value: '#8a2459', label: t('Prune') },
  { value: '#4a2f91', label: t('Indigo') }, { value: '#174b86', label: t('Marine') }, { value: '#075957', label: t('Pétrole') }, { value: '#1f5c38', label: t('Sapin') },
];

export function gridColorName(value: string) {
  const color = canonicalFillColor(value);
  return colorGrid.find(swatch => swatch.value === color)?.label;
}
