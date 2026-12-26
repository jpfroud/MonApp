import { reactionChoices } from './BoardReactions';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';
import { roundedSticky } from './sticky-appearance.ts';
import type { BoardObject, StickyReactionCount } from './model';

type Box = { x: number; y: number; width: number; height: number };

/** Comme dans Mural, la pastille suit l’échelle du tableau et disparaît sous 30 %. */
export const pillMinimumZoom = 0.3;
const smallestNote = 24;
export const pillHeight = 22;
/** Place prise sous le post-it par deux rangées, pour ce qui doit la redessiner. */
export const pillsBelow = 48;
/** La pastille mord de si peu sur le post-it que ses étiquettes restent entières. */
const overlap = 7;
const gap = 3;
const fontSize = 13;
const emojis = new Map(reactionChoices.map(({ kind, emoji }) => [kind, emoji]));
const widths = new Map<string, number>();

export const showsPills = (note: BoardObject, zoom: number) => note.type === 'sticky' && note.opacity !== 0
  && zoom >= pillMinimumZoom && note.w * zoom >= smallestNote;

/** Début de la rangée, à cheval sur le bas du post-it ; un post-it rond n’a rien dans son coin. */
export function pillStart(note: BoardObject) {
  const area = rotatedShapeBounds(note);
  const round = roundedSticky(note);
  return { x: area.x + (round ? area.w * 0.25 : 8), y: area.y + area.h * (round ? 0.96 : 1) - overlap, right: area.x + area.w };
}

/** Une pastille par réaction ; celles qui ne tiennent pas passent à la ligne. `record` reçoit la place de chacune. */
export function drawReactionPills(context: CanvasRenderingContext2D, note: BoardObject, reactions: readonly StickyReactionCount[], font: string,
  record?: (reaction: StickyReactionCount, box: Box) => void) {
  const start = pillStart(note);
  let { x, y } = start;
  context.save();
  context.globalAlpha *= note.opacity ?? 1;
  context.font = `650 ${fontSize}px ${font}`;
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  for (const reaction of reactions) {
    const emoji = emojis.get(reaction.kind);
    if (!emoji || reaction.count <= 0) continue;
    const label = `${emoji} ${reaction.count}`;
    let width = widths.get(label);
    if (width === undefined) widths.set(label, width = context.measureText(label).width + 14);
    if (x > start.x && x + width > start.right) {
      x = start.x;
      y += pillHeight + gap;
    }
    context.beginPath();
    context.roundRect(x, y, width, pillHeight, pillHeight / 2);
    context.fillStyle = '#ffffff';
    context.fill();
    context.lineWidth = reaction.mine ? 2 : 1;
    context.strokeStyle = reaction.mine ? '#2f66e8' : '#c9d1dc';
    context.stroke();
    context.fillStyle = '#2c3f4e';
    context.fillText(label, x + 7, y + pillHeight / 2 + 0.5);
    record?.(reaction, { x, y, width, height: pillHeight });
    x += width + gap;
  }
  context.restore();
}
