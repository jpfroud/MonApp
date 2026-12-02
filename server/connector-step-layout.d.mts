import type { BoardObject, BoardOperation } from '../src/model';

type Patch = Extract<BoardOperation, { kind: 'update' }>['patch'];
export function connectorStepReason(connector: BoardObject | undefined, from: BoardObject | undefined, to: BoardObject | undefined): string | undefined;
export function connectorStepEndpointAnchor(from: BoardObject, to: BoardObject): string;
export function connectorStepAnchor(connector: BoardObject, from: BoardObject, to: BoardObject): string;
export function connectorStepPlan(connector: BoardObject, from: BoardObject, to: BoardObject, stepId: string, upstreamId: string):
  { step: BoardObject; upstream: BoardObject; redirect: Patch; restore: Patch };
