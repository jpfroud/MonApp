import type { BoardObject } from '../src/model';

export const noteDragBatchType: 'op-batch-duplicate-notes';
export function isDragCopySource(object: BoardObject | undefined, includeSimpleObjects?: boolean): boolean;
