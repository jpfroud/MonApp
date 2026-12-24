import { t } from '../i18n/text.ts';

/** Teintes d’Unicode, de la plus claire à la plus foncée ; 0 garde le jaune. */
export const skinTones = [0, 1, 2, 3, 4, 5] as const;
export type SkinTone = typeof skinTones[number];
export const skinToneLabels: Record<SkinTone, string> = {
  0: t('Sans teinte'), 1: t('Peau claire'), 2: t('Peau moyennement claire'), 3: t('Peau légèrement mate'), 4: t('Peau mate'), 5: t('Peau foncée'),
};

const joiner = '\u200d';

/** L’émoji dans cette teinte : elle suit chaque personne ou chaque main, sauf la poignée de main qui unit deux personnes. */
export function tonedEmoji(emoji: string, tone: number) {
  if (!tone) return emoji;
  const parts = emoji.split(joiner);
  // Les mains de ce dernier bloc peuvent être plus récentes que le navigateur.
  return parts.map((part, index) => index && part === '🤝' ? part
    : part.replace(/([\p{Emoji_Modifier_Base}\u{1faf0}-\u{1faff}])\ufe0f?/u, (_, base: string) => base + String.fromCodePoint(0x1f3fa + tone))).join(joiner);
}
