import { markedName } from '../../server/visitor-identity.mjs';
import type { TypingPreview } from './typing-previews';

type Box = { x: number; y: number; width: number; height: number };

/** Qui écrit ici : un contour et un nom, dans la couleur du curseur de cette personne. Plusieurs noms se suivent. */
export function drawTypingMark(context: CanvasRenderingContext2D, box: Box, angle: number, writers: readonly TypingPreview[], font: string) {
  const latest = writers[writers.length - 1];
  const pad = 3;
  context.save();
  context.translate(box.x + box.width / 2, box.y + box.height / 2);
  context.rotate(angle * Math.PI / 180);
  context.translate(-box.width / 2, -box.height / 2);
  context.strokeStyle = latest.color;
  context.lineWidth = 2;
  context.beginPath();
  context.roundRect(-pad, -pad, box.width + pad * 2, box.height + pad * 2, 4);
  context.stroke();
  context.font = `650 11px ${font}`;
  context.textBaseline = 'middle';
  let left = -pad;
  for (const writer of [...writers].reverse().slice(0, 3)) {
    const name = markedName(writer, 22);
    const width = context.measureText(name).width + 12;
    context.fillStyle = writer.color;
    context.beginPath();
    context.roundRect(left, -pad - 21, width, 19, 4);
    context.fill();
    context.fillStyle = '#fff';
    context.fillText(name, left + 6, -pad - 11);
    left += width + 3;
  }
  context.restore();
}
