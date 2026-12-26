import { canonicalFillColor } from './canvas-object-style.ts';
import { t } from './i18n/text.ts';

export type StickyTheme = { label: string; colors: readonly string[] };

/** Harmonies de cinq teintes, prises dans la grille commune : chacune reste modifiable à la main ensuite. */
export const stickyThemes: readonly StickyTheme[] = [
  { label: t('Classique'), colors: ['#fff1a5', '#f5c8d3', '#cbdcfa', '#bde9e1', '#d8d2fc'] },
  { label: t('Pastel'), colors: ['#f9e1a9', '#ffe0cf', '#e9c4f4', '#b7e5f4', '#e1ecb3'] },
  { label: t('Chaud'), colors: ['#f5d18c', '#ffc89b', '#f6a99d', '#efa9c4', '#e7c7af'] },
  { label: t('Froid'), colors: ['#9eddd7', '#93cfe0', '#b7c2ef', '#c3b1ec', '#bde4ae'] },
  { label: t('Vif'), colors: ['#f2b61f', '#ee7a2f', '#d6478f', '#2f66e8', '#2f9e5b'] },
  { label: t('Neutre'), colors: ['#efe8d6', '#eef1f4', '#c9d3e1', '#a3aebb', '#c5d6b7'] },
];

/**
 * Teinte de chaque objet dans un thème. Les objets d’une même couleur restent d’une même couleur ;
 * s’ils la partagent tous, le thème les répartit l’un après l’autre.
 */
export function themedFills(fills: readonly string[], { colors }: StickyTheme): string[] {
  const groups = new Map<string, number>();
  for (const fill of fills) {
    const base = (canonicalFillColor(fill) ?? fill).slice(0, 7);
    if (!groups.has(base)) groups.set(base, groups.size);
  }
  return fills.map((fill, index) => colors[(groups.size === 1 ? index : groups.get((canonicalFillColor(fill) ?? fill).slice(0, 7))!) % colors.length]);
}
