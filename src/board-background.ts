import { t } from './i18n/text.ts';
/** Fond du tableau sous un objet, et encre qui s’y lit s’il est sombre. */
export type BoardPaper = { surface: string; ink?: string };

export const boardBackgrounds = {
  mist: { label: t('Brume'), surface: '#f2f5f9', grid: '#d9dcec' },
  white: { label: t('Blanc'), surface: '#ffffff', grid: '#dce4ef' },
  sand: { label: t('Sable'), surface: '#f8f0df', grid: '#e1d3b6' },
  mint: { label: t('Menthe'), surface: '#eaf5ee', grid: '#c1ddcf' },
  sky: { label: t('Ciel'), surface: '#edf5fd', grid: '#c6dcf1' },
  lilac: { label: t('Lilas'), surface: '#f5effd', grid: '#d9c9ec' },
  rose: { label: t('Rose'), surface: '#faedf1', grid: '#e5cad5' },
  fog: { label: t('Gris clair'), surface: '#eceff2', grid: '#c9d0da' },
  slate: { label: t('Ardoise'), surface: '#394453', grid: '#657385', ink: '#f2f6fc' },
  graphite: { label: t('Graphite'), surface: '#282d37', grid: '#505968', ink: '#f2f6fc' },
  night: { label: t('Nuit'), surface: '#171b23', grid: '#394657', ink: '#f2f6fc' },
} as const;

export type BoardBackground = keyof typeof boardBackgrounds;
export const defaultBoardBackground: BoardBackground = 'mist';

export function isBoardBackground(value: unknown): value is BoardBackground {
  return typeof value === 'string' && Object.hasOwn(boardBackgrounds, value);
}
