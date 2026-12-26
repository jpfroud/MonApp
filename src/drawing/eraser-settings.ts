import { t } from '../i18n/text.ts';
export type EraserMode = 'touch' | 'stroke';
export interface EraserSettings { mode: EraserMode; size: number }

/** Diamètres à l’écran : la gomme garde la même taille sous le pointeur, quel que soit le zoom. */
export const eraserSizes = [{ size: 14, label: t('Fine') }, { size: 28, label: t('Moyenne') }, { size: 56, label: t('Large') }] as const;
export const defaultEraser: EraserSettings = { mode: 'touch', size: 14 };

const key = (userId: string) => `canevif.eraser.v1:${userId}`;

export function readEraser(userId: string): EraserSettings {
  try {
    const stored = JSON.parse(window.localStorage.getItem(key(userId)) ?? 'null') as Partial<EraserSettings> | null;
    return { mode: stored?.mode === 'stroke' ? 'stroke' : 'touch', size: eraserSizes.some(({ size }) => size === stored?.size) ? stored!.size! : defaultEraser.size };
  } catch { return defaultEraser; }
}

export function saveEraser(userId: string, settings: EraserSettings) {
  try { window.localStorage.setItem(key(userId), JSON.stringify(settings)); } catch { /* Le réglage vaut encore pour cette page. */ }
}
