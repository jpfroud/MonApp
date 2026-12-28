import { canonicalFillColor } from './canvas-object-style.ts';

type Box = { x: number; y: number; width: number; height: number };

/** Estompe la dernière ligne visible d’une note qui ne montre pas tout son texte. Un fond transparent n’a pas de couleur où se fondre. */
export function fadeLongText(context: CanvasRenderingContext2D, box: Box, lines: number, leading: number, fill: string) {
  const paper = canonicalFillColor(fill);
  // Sous une opacité, repeindre le papier foncerait la ligne au lieu de l’estomper.
  if (!/^#[\da-f]{6}$/u.test(paper) || !lines || context.globalAlpha < 1) return;
  const bottom = box.y + Math.min(box.height, lines * leading);
  const top = Math.max(box.y, bottom - leading);
  const gradient = context.createLinearGradient(0, top, 0, bottom);
  gradient.addColorStop(0, `${paper}00`);
  gradient.addColorStop(0.85, `${paper}f2`);
  gradient.addColorStop(1, paper);
  context.save();
  context.fillStyle = gradient;
  // Au-delà du dégradé, sa dernière couleur : le bas des lettres « g » ou « p » ne ressort pas dessous.
  context.fillRect(box.x, top, box.width, Math.max(bottom, box.y + box.height) - top);
  context.restore();
}
