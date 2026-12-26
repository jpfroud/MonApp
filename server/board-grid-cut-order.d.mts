import type { BoardObject } from '../src/model';

export function gridCutDependencies(object: BoardObject): string[];
export function orderGridCutObjects(objects: readonly BoardObject[], options?: { allowExternalFrames?: boolean }): BoardObject[];
