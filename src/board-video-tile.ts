import type { BoardObject } from './model';
import { t } from './i18n/text.ts';

export const videoTileColors = { surface: '#1d2d4b', border: '#53678a', disc: '#dfebfd', play: '#243858', label: '#f1f6ff' }; // hors traduction : couleur

export function videoTileLayout(object: BoardObject) {
  const { x, y, w, h } = object;
  const radius = Math.min(12, w / 5, h / 5);
  const fontSize = Math.min(16, h / 7, w / 8);
  const disc = Math.min(24, w / 6, h / 6);
  const center = { x: x + w / 2, y: y + h * 0.43 };
  const play = [
    { x: center.x - disc * 0.25, y: center.y - disc * 0.39 },
    { x: center.x + disc * 0.44, y: center.y },
    { x: center.x - disc * 0.25, y: center.y + disc * 0.39 },
  ];
  const label = object.text?.trim() || t('Vidéo du tableau');
  return { radius, fontSize, disc, center, play, label, labelBaseline: y + h * 0.76, labelWidth: w * 0.86 };
}
