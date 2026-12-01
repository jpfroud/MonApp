import { isConnectionLine } from './connection-line.ts';
import { frameContentSelection } from './frame-layout.ts';
import type { BoardObject } from './model';

export interface DiagramFrameProjection {
  readonly frame: BoardObject;
  readonly objects: BoardObject[];
}

export const diagramMoveOffsets = { left: [-16, 0], right: [16, 0], up: [0, -16], down: [0, 16] } as const;
export type DiagramMoveDirection = keyof typeof diagramMoveOffsets;

export function isMovableDiagramShape(frame: BoardObject, shape: BoardObject, linkedCopyIds: ReadonlySet<string>) {
  return frame.type === 'frame' && !frame.locked && !linkedCopyIds.has(frame.id)
    && (shape.type === 'rect' || shape.type === 'ellipse') && shape.frameParentId === frame.id
    && !shape.locked && shape.groupId == null && !Object.hasOwn(shape, 'mindMapParentId') && !linkedCopyIds.has(shape.id);
}

export function projectDiagramFrame(
  objects: readonly BoardObject[],
  frameId: string,
  previous?: DiagramFrameProjection | null,
): DiagramFrameProjection | null {
  const frame = objects.find(object => object.id === frameId);
  if (frame?.type !== 'frame') return null;

  const branch = frameContentSelection(objects, [frame.id]);
  const members = new Set(branch.map(object => object.id));
  const anchors = new Set(branch.filter(object => !isConnectionLine(object)).map(object => object.id));
  const visible = objects.filter(object => {
    const member = members.has(object.id);
    if (!isConnectionLine(object)) return member;
    const { fromId, toId } = object;
    if ((fromId != null && !anchors.has(fromId)) || (toId != null && !anchors.has(toId))) return false;
    return member || (object.type === 'connector' && object.frameParentId == null && fromId != null && toId != null);
  });

  if (previous?.frame === frame && previous.objects.length === visible.length
    && previous.objects.every((object, index) => object === visible[index])) return previous;
  return { frame, objects: visible };
}
