import type { BoardOperation } from '../src/model';
export function isTurnBatch(operations: readonly BoardOperation[]): boolean;
export function updateBatchLimit(operations: readonly BoardOperation[], turnBatches?: boolean): number;
