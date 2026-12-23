import { canonicalFillColor } from './canvas-object-style.ts';
import { colorGrid } from './color-grid.ts';

export type StickyTheme = { label: string; colors: readonly string[] };

const tint = (label: string) => colorGrid.find(swatch => swatch.label === label)!.value;
const theme = (label: string, ...names: string[]): StickyTheme => ({ label, colors: names.map(tint) });

/** Harmonies de cinq teintes, prises dans la grille commune : chacune reste modifiable à la main ensuite. */
export const stickyThemes: readonly StickyTheme[] = [
  theme('Classique', 'Jaune', 'Rose', 'Bleu', 'Menthe', 'Lilas'),
  theme('Pastel', 'Sable', 'Pêche', 'Lavande', 'Glacier', 'Citron'),
  theme('Chaud', 'Ocre clair', 'Abricot', 'Corail', 'Framboise', 'Argile'),
  theme('Froid', 'Turquoise', 'Lagon', 'Iris', 'Glycine', 'Pistache'),
  theme('Vif', 'Or', 'Orange', 'Fuchsia', 'Bleu roi', 'Vert'),
  theme('Neutre', 'Lin', 'Brume', 'Gris', 'Gris acier', 'Sauge'),
];

/**
 * Teinte de chaque post-it dans un thème. Les post-it d’une même couleur restent d’une même couleur ;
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
