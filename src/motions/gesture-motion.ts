import type { BoardObject, Point } from '../model';
import { motionIdLimit, motionPlaceLimit } from '../../server/motion-limits.mjs';
import { gestureChanges } from '../held-gestures.ts';
import type { SelectionHandle, SelectionSide } from '../selection-scale.ts';
import { motionOrigin, motionPlace, motionRoots, scaleValues, type Motion, type MotionShape } from './object-motions.ts';

type Gesture = { kind: 'move'; ids: readonly string[] }
  | { kind: 'scale'; ids: readonly string[]; handle: SelectionHandle; end: Point; frame: { x: number; y: number; w: number; h: number } }
  | { kind: 'stretch'; ids: readonly string[]; handle: SelectionHandle | SelectionSide; end: Point; frame: { x: number; y: number; w: number; h: number } }
  | { kind: 'turn'; ids: readonly string[]; center: Point; angle: number }
  /** `main` : l’objet tiré, montré seul quand trop d’autres le suivent. */
  | { kind: 'places'; main?: string };

const straight = new Set(['line', 'arrow', 'connector']);

/** Ce qu’un geste fait bouger, au plus court : un mouvement commun quand il existe, sinon la place de chacun. */
export function gestureMotion(before: ReadonlyMap<string, BoardObject>, after: ReadonlyMap<string, BoardObject>, gesture: Gesture): Motion | undefined {
  const changes = gestureChanges(before, after);
  const motion = (ids: readonly string[], shape: MotionShape): Motion | undefined => {
    const first = before.get(ids[0]);
    return first && ids.length <= motionIdLimit ? { ids: [...ids], from: motionOrigin(first), ...shape } : undefined;
  };
  if (gesture.kind === 'places') {
    const all = [...changes.keys()];
    const ids = all.length <= motionPlaceLimit ? all : gesture.main && changes.has(gesture.main) ? [gesture.main] : [];
    return motion(ids, { kind: 'places', values: ids.map(id => motionPlace(after.get(id)!, before.get(id)!)) });
  }
  const moving = gesture.ids.filter(id => changes.has(id));
  // Une liaison suit ses objets : elle ne dit pas de combien le geste avance.
  const line = (id: string) => Number(straight.has(before.get(id)!.type));
  const ids = (gesture.kind === 'move' ? motionRoots(moving, before) : moving).sort((first, second) => line(first) - line(second));
  if (!ids.length) return undefined;
  if (gesture.kind === 'move') {
    const { x, y } = after.get(ids[0])!;
    return motion(ids, { kind: 'at', values: [x, y] });
  }
  return motion(ids, gesture.kind === 'turn' ? { kind: 'turn', values: [gesture.center.x, gesture.center.y, gesture.angle] }
    : { kind: gesture.kind, values: scaleValues(gesture.handle, gesture.end, gesture.frame) });
}
