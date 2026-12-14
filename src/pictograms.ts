import { pictogramLabels } from './pictogram-labels.ts';
import { decodePictogram, encodePictogram } from '../server/pictogram-png.mjs';

export type Pictogram = { readonly id: string; readonly label: string };

function normalize(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('œ', 'oe').replaceAll('æ', 'ae')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const catalog = pictogramLabels.map(([id, label, aliases]) => ({
  pictogram: { id, label }, words: normalize([label, id, aliases].join(' ')),
}));
export const pictograms: readonly Pictogram[] = catalog.map(item => item.pictogram);
const byId = new Map<string, typeof catalog[number]>(catalog.map(item => [item.pictogram.id, item]));

export function pictogramById(id: string): Pictogram | undefined {
  return byId.get(id)?.pictogram;
}

export function searchPictograms(query: string): readonly Pictogram[] {
  const clean = normalize(query);
  if (!clean) return pictograms;
  const terms = clean.split(' ');
  return catalog.filter(item => terms.every(term => item.words.includes(term))).map(item => item.pictogram);
}

export function pictogramUrl(icon: Pictogram, color: string): string {
  return encodePictogram(icon.id, color);
}

export function identifyPictogram(url?: string | null): { pictogram: Pictogram; color: string } | undefined {
  const match = decodePictogram(url);
  if (!match) return;
  const pictogram = pictogramById(match.id);
  if (pictogram) return { pictogram, color: match.color };
}
