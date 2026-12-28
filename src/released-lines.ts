import { connectionGeometry, isConnectionLine } from './connection-line.ts';
import { lineEndPatch, type LineEndPatch } from './line-end.ts';
import type { BoardObject } from './model';

/** Liaisons libérées par ces suppressions, chacune posée là où on la voit. Les verrouillées restent telles quelles. */
export function releasedLines(removed: readonly BoardObject[], scene: readonly BoardObject[]): { id: string; patch: LineEndPatch }[] {
  const gone = new Set(removed.map(object => object.id));
  const loose = scene.filter(object => isConnectionLine(object) && !object.locked && !object.cardDependency && !gone.has(object.id)
    && (gone.has(object.fromId ?? '') || gone.has(object.toId ?? '')));
  if (!loose.length) return [];
  const objects = new Map(scene.map(object => [object.id, object]));
  return loose.map(line => {
    const { start, end } = connectionGeometry(line, objects);
    const from = gone.has(line.fromId ?? ''), to = gone.has(line.toId ?? '');
    const first = lineEndPatch(line, from ? { edge: 'from', end: start, fixed: end } : { edge: 'to', end, fixed: start });
    return { id: line.id, patch: from && to ? { ...first, ...lineEndPatch({ ...line, ...first } as BoardObject, { edge: 'to', end, fixed: start }), fromId: null } : first };
  });
}
