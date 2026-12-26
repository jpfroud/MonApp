import { atomicLifecycleMessageLimit, atomicUpdateMessageLimit } from './validation.mjs';

/** Une rotation réécrit les points de chaque trait : un croquis tourné d’un bloc pèse bien plus qu’un déplacement. */
export function isTurnBatch(operations) {
  return Array.isArray(operations) && operations.length > 0
    && operations.every(operation => operation?.kind === 'update' && operation.patch?.x !== undefined && operation.patch.y !== undefined)
    && operations.some(({ patch }) => patch.turned !== undefined || patch.points !== undefined);
}

/** Taille admise pour un lot de modifications ; `turnBatches`, dans `snapshot`, annonce celle d’une rotation. */
export const updateBatchLimit = (operations, turnBatches = true) => turnBatches && isTurnBatch(operations) ? atomicLifecycleMessageLimit : atomicUpdateMessageLimit;
