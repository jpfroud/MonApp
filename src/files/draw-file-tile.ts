import { drawTextLine, lineWidth } from '../distant-text';
import type { BoardObject } from '../model';
import { badgePaths, fileTileColors, fileTileLayout, fitted } from './file-tiles';

function trace(context: CanvasRenderingContext2D, points: readonly { x: number; y: number }[]) {
  context.beginPath();
  for (const [index, { x, y }] of points.entries()) context[index ? 'lineTo' : 'moveTo'](x, y);
  context.closePath();
}

/** Dessine une tuile de fichier dans l’espace du tableau. */
export function drawFileTile(context: CanvasRenderingContext2D, object: BoardObject, zoom: number, font: string, strokeWidth: number) {
  const { x, y, w, h } = object;
  if (!(w > 0 && h > 0)) return;
  const weight = (bold: boolean, size: number) => `${bold ? 600 : 400} ${size}px ${font}`;
  const { radius, surface, border, badge, page, picture, lines } = fileTileLayout(object, (text, size) => lineWidth(context, weight(true, size), text));
  context.beginPath();
  context.roundRect(x, y, w, h, radius);
  context.fillStyle = surface;
  context.fill();
  if (strokeWidth) {
    context.strokeStyle = border;
    context.stroke();
  }
  if (page) {
    context.fillStyle = fileTileColors.page;
    context.fillRect(page.x, page.y, page.w, page.h);
  }
  if (page && picture) {
    const place = fitted(page, picture.naturalWidth, picture.naturalHeight);
    context.fillStyle = '#ffffff';
    context.fillRect(place.x, place.y, place.w, place.h);
    context.drawImage(picture, place.x, place.y, place.w, place.h);
    context.lineWidth = 1 / zoom;
    context.strokeStyle = fileTileColors.border;
    context.strokeRect(place.x, place.y, place.w, place.h);
  } else {
    const paths = badgePaths(badge);
    trace(context, paths.page);
    context.fillStyle = badge.color;
    context.fill();
    trace(context, paths.fold);
    context.fillStyle = '#ffffff66';
    context.fill();
    context.fillStyle = '#ffffff';
    drawTextLine(context, { text: badge.text, x: badge.x + badge.w / 2, y: badge.y + badge.h * 0.72, font: `700 ${badge.fontSize}px ${font}`,
      size: badge.fontSize, align: 'center', limit: badge.w * 0.86 }, zoom);
  }
  for (const { text, x: left, y: baseline, size, bold, color } of lines) {
    context.fillStyle = color;
    drawTextLine(context, { text, x: left, y: baseline, font: weight(bold, size), size }, zoom);
  }
}
