import type { BoardObject } from './model';
import { frameRootFrames } from '../server/frame-hierarchy.mjs';

export type PresentationSequence = { version: string; frames: Array<{ id: string; omitted: boolean }> };
type FrameList = Pick<PresentationSequence, 'frames'>;
type PresentationFrame = { frame: BoardObject; omitted: boolean };

export function projectPresentationFrames(objects: readonly BoardObject[], sequence?: FrameList): PresentationFrame[] {
  const remaining = new Map<string, BoardObject>();
  for (const object of objects) if (object.type === 'frame') remaining.set(object.id, object);

  const ordered: PresentationFrame[] = [];
  for (const { id, omitted } of sequence?.frames ?? []) {
    const frame = remaining.get(id);
    if (!frame) continue;
    ordered.push({ frame, omitted });
    remaining.delete(id);
  }
  for (const frame of remaining.values()) ordered.push({ frame, omitted: false });
  return ordered;
}

export function orderedPresentationFrames(objects: readonly BoardObject[], sequence?: FrameList): BoardObject[] {
  const frames = frameRootFrames(objects);
  return sequence ? projectPresentationFrames(frames, sequence).filter(entry => !entry.omitted).map(entry => entry.frame) : frames;
}
