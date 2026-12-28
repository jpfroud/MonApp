import { plainWords } from '../plain-words';
import { locale, t } from '../i18n/text.ts';
import { words as wordList } from '../i18n/words.ts';
import lines from './emoji-data';

export type Emoji = { emoji: string; label: string; words: string; toned: boolean; version: number };
export type EmojiFamily = { id: string; label: string; emojis: readonly Emoji[] };

const families = [
  ['smileys', t('Smileys et émotions')], ['people', t('Personnes et corps')], ['nature', t('Animaux et nature')], ['food', t('Nourriture et boissons')],
  ['travel', t('Voyages et lieux')], ['activities', t('Activités')], ['objects', t('Objets')], ['symbols', t('Symboles')], ['flags', t('Drapeaux')],
] as const;

/** Dernière version d’Unicode dont tous les émojis ont leur dessin sur le serveur (scripts/generate-emoji-drawings.mjs). */
const drawnVersion = 17;

/** Un émoji sans dessin n’est montré que si la police de ce poste le connaît ; sans cela, on ne verrait qu’un carré vide. */
function drawing() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return () => true;
  context.font = '20px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  context.textBaseline = 'top';
  const { width } = context.measureText('😀');
  return (emoji: string) => {
    context.clearRect(0, 0, 32, 32);
    context.fillText(emoji, 2, 4);
    const { data } = context.getImageData(0, 0, 32, 32);
    // En couleurs et d’un seul tenant : ni lettre, ni carré vide, ni suite de deux dessins.
    return context.measureText(emoji).width < width * 1.5 && data.some((value, index) => index % 4 === 0 && data[index + 3] > 128
      && Math.max(value, data[index + 1], data[index + 2]) - Math.min(value, data[index + 1], data[index + 2]) > 24);
  };
}

let known: readonly EmojiFamily[] | undefined;
export const emojiFamilies = () => known ??= readEmojiFamilies(drawing());

/** `draws` : ce poste sait dessiner cet émoji. */
export function readEmojiFamilies(draws: (emoji: string) => boolean): readonly EmojiFamily[] {
  const translated = wordList('emojis');
  // Un essai par version suffit : un poste les reçoit toutes à la fois.
  const versions = new Map<number, boolean>();
  return families.map(([id, label], index) => ({ id, label, emojis: lines[index].split('\n').map(line => {
    const [emoji, french, words, notes] = line.split('|');
    // Les mots de la liste sont déjà dans les deux langues : seul le nom change, et le nom français se trouve encore.
    const name = translated[emoji] ?? french;
    return { emoji, label: name.charAt(0).toLocaleUpperCase(locale) + name.slice(1), words: plainWords(name === french ? `${name} ${words} ${label}` : `${name} ${french} ${words} ${label}`),
      toned: notes.endsWith('t'), version: Number.parseFloat(notes) || 0 };
  }).filter(({ emoji, version }) => {
    if (version <= drawnVersion) return true;
    if (!versions.has(version)) versions.set(version, draws(emoji));
    return versions.get(version);
  }) }));
}

/** Un mot tapé commence un des mots de l’émoji. Son nom passe devant, puis un mot entier : « chat » trouve le chat avant le château. */
export function findEmojis(query: string, among = emojiFamilies()) {
  const spaced = (text: string) => ` ${plainWords(text)} `.replace(/['-]/gu, ' ');
  const asked = spaced(query).split(/\s+/u).filter(Boolean);
  const found: { emoji: Emoji; rank: number }[] = [];
  for (const { emojis } of among) for (const emoji of emojis) {
    const words = ` ${emoji.words} `.replace(/['-]/gu, ' ');
    if (!asked.every(word => words.includes(` ${word}`))) continue;
    const name = spaced(emoji.label);
    const rank = name.startsWith(` ${asked[0]} `) ? 0 : asked.every(word => name.includes(` ${word} `)) ? 1 : asked.every(word => words.includes(` ${word} `)) ? 2 : 3;
    found.push({ emoji, rank });
  }
  return found.sort((a, b) => a.rank - b.rank).map(({ emoji }) => emoji);
}
