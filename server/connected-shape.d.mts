import type { BoardObject } from '../src/model';

export const connectedShapeBatchType: 'op-batch-connected-shape';
export type ConnectedShapeDirection = 'right' | 'down' | 'left' | 'up';
export type ConnectorDrop = { x: number; y: number; target: 'same' | 'sticky' | 'rect' | 'ellipse' };
export type ConnectedShapeGuard = { sourceId: string; sourceRevision: number } &
  ({ direction: ConnectedShapeDirection; drop?: never } | { drop: ConnectorDrop; direction?: never });
export function isConnectorDropSource(object: BoardObject | undefined): object is BoardObject & { type: 'rect' | 'ellipse' | 'sticky' };
export function isConnectedShapeSource(object: BoardObject | undefined): object is BoardObject & { type: 'rect' | 'ellipse' };
export function connectedShapeGuardInput(input: unknown): ConnectedShapeGuard;
export function connectedShapePair(source: BoardObject, placement: ConnectedShapeDirection | ConnectorDrop, shapeId: string, connectorId: string): [BoardObject, BoardObject];
