import { t } from './i18n/text.ts';
const badgeSize = 11;
const badgeGap = 5;
const badgeWidth = 160;

/** Étiquette du dernier éditeur, sous l’objet : ni son texte, ni le titre d’une zone, ni un libellé de trait n’en sont couverts. */
export type LastEditorBadge = { name: string; x: number; y: number; width: number; alpha: number; endsAtX?: boolean };

/** Se lit à l’échelle du tableau, comme sur un post-it, et disparaît quand elle serait illisible. */
export function drawLastEditorBadges(context: CanvasRenderingContext2D, badges: readonly LastEditorBadge[], zoom: number, font: string) {
  if (!badges.length || badgeSize * zoom < 7) return;
  context.save();
  context.font = `650 ${badgeSize}px ${font}`;
  context.textAlign = 'left';
  context.textBaseline = 'top';
  for (const { name, x, y, width, alpha, endsAtX } of badges) {
    const label = t('Édition · {name}', { name });
    const shown = Math.min(context.measureText(label).width + 8, Math.max(width, badgeWidth));
    const left = endsAtX ? x - shown : x;
    context.globalAlpha = alpha;
    context.fillStyle = '#f5f2ff';
    context.beginPath();
    context.roundRect(left, y + badgeGap, shown, badgeSize + 4, 3);
    context.fill();
    context.fillStyle = '#433667';
    context.fillText(label, left + 4, y + badgeGap + 2, shown - 8);
  }
  context.restore();
}
