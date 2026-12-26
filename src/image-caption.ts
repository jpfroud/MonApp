import type { BoardObject } from './model.ts';

/** Longueur d’une légende saisie depuis la barre. */
export const imageCaptionLimit = 250;
const hiddenInk = '#00000000';

type Captioned = Pick<BoardObject, 'type' | 'text' | 'textColor' | 'fontSize' | 'x' | 'y' | 'w' | 'h'>;

export const hasImageCaption = ({ type, text }: Pick<BoardObject, 'type' | 'text'>) => type === 'image' && Boolean(text?.trim());

/** Une légende masquée garde son texte avec une encre transparente : les images plus anciennes du serveur la relisent et ne la montrent pas non plus. */
export const imageCaptionHidden = ({ textColor }: Pick<BoardObject, 'textColor'>) => textColor === hiddenInk;
export const imageCaptionPatch = (hidden: boolean) => ({ textColor: hidden ? hiddenInk : '#343654' });

/** Bandeau au bas de l’image, dans son cadre ; `count` rend le nombre de lignes pour une largeur donnée. */
export function imageCaptionLayout(object: Captioned, count: (width: number) => number) {
  const size = object.fontSize ?? 14;
  const leading = size * 1.35;
  const padding = Math.min(8, object.w * 0.05);
  const width = Math.max(0, object.w - 2 * padding);
  const wanted = Math.max(1, count(width)) * leading + 2 * padding;
  const h = Math.min(object.h, Math.max(leading + 2 * padding, Math.min(wanted, object.h * 0.5)));
  return { size, leading, band: { x: object.x, y: object.y + object.h - h, w: object.w, h },
    text: { x: object.x + padding, y: object.y + object.h - h + padding, w: width, h: Math.max(0, h - 2 * padding) } };
}

export const imageCaptionBand = '#ffffffeb';
