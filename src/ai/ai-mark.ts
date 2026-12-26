import type { BoardObject } from '../model';

const size = 13;

/** Étincelle au coin d’un objet né d’une proposition de l’IA. Elle garde sa taille à l’écran et s’efface sur un objet trop petit. */
export function drawAiMark(context: CanvasRenderingContext2D, { x, y, w, h }: BoardObject, zoom: number) {
  if (Math.min(w, h) * zoom < 24) return;
  const unit = 1 / zoom;
  const cx = x + w - 2 * unit, cy = y + 2 * unit, arm = size / 2 * unit;
  context.save();
  context.beginPath();
  context.arc(cx, cy, (size / 2 + 3) * unit, 0, Math.PI * 2);
  context.fillStyle = '#fff';
  context.fill();
  context.lineWidth = unit;
  context.strokeStyle = '#8cb8b5';
  context.stroke();
  context.beginPath();
  context.moveTo(cx, cy - arm);
  for (const [px, py] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) context.quadraticCurveTo(cx, cy, cx + px * arm, cy + py * arm);
  context.fillStyle = '#006e6c';
  context.fill();
  context.restore();
}
