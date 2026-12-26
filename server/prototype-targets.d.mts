import type { BoardObject, PrototypeBranch } from '../src/model';

export function canBePrototypeHotspot(object: { type: string }): boolean;
export function prototypeBranchAvailable(branch: PrototypeBranch, byId: (id: string) => BoardObject | undefined,
  options?: { allowMissing?: boolean }): boolean;
export function detachUnavailablePrototypeBranch(object: BoardObject, byId: (id: string) => BoardObject | undefined): BoardObject;
