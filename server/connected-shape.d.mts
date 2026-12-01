import type { BoardObject } from '../src/model';

export const connectedShapeBatchType: 'op-batch-connected-shape';
export type ConnectedShapeDirection = 'right' | 'down' | 'left' | 'up';
export type ConnectedShapeGuard = { sourceId: string; sourceRevision: number; direction: ConnectedShapeDirection };
export function isConnectedShapeSource(object: BoardObject | undefined): object is BoardObject & { type: 'rect' | 'ellipse' };
export function connectedShapeGuardInput(input: unknown): ConnectedShapeGuard;
export function connectedShapePair(source: BoardObject, direction: ConnectedShapeDirection, shapeId: string, connectorId: string): [BoardObject, BoardObject];
