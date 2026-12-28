import { shownBox } from '../export-coverage.ts';
import type { BoardObject } from '../model';

/** Traits du croquis auquel ce trait appartient ; rien pour un trait seul, ou si le groupe réunit autre chose que des traits. */
export function sketchStrokes(object: BoardObject | undefined, objects: ReadonlyMap<string, BoardObject>): BoardObject[] | undefined {
  if (object?.type !== 'pen' || !object.groupId) return;
  const strokes: BoardObject[] = [];
  for (const member of objects.values()) {
    if (member.groupId !== object.groupId) continue;
    if (member.type !== 'pen') return;
    strokes.push(member);
  }
  return strokes;
}

/** Croquis que cette sélection prend en entier. */
export function selectedSketch(selection: readonly BoardObject[], objects: ReadonlyMap<string, BoardObject>) {
  const strokes = selection.length > 1 ? sketchStrokes(selection[0], objects) : undefined;
  return strokes?.length === selection.length && selection.every(({ groupId }) => groupId === strokes[0].groupId) ? strokes : undefined;
}

/** Ce qu’une étape montre : un croquis se cadre avec tous ses traits. */
export function stepBox(step: BoardObject, objects: ReadonlyMap<string, BoardObject>) {
  const boxes = (sketchStrokes(step, objects) ?? [step]).map(object => shownBox(object, objects));
  const x = Math.min(...boxes.map(box => box.x));
  const y = Math.min(...boxes.map(box => box.y));
  return { x, y, w: Math.max(...boxes.map(box => box.x + box.w)) - x, h: Math.max(...boxes.map(box => box.y + box.h)) - y };
}
