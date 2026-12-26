import type { BoardObject } from '../src/model';

export const facilitatorLockV1: 'sqlite-v1';
export const facilitatorLockV2: 'sqlite-v2';
export const facilitatorLockV3: 'sqlite-v3';
export type FacilitatorLockContract = typeof facilitatorLockV1 | typeof facilitatorLockV2 | typeof facilitatorLockV3;
export function isFacilitatorLockTarget(object?: BoardObject | null, contract?: FacilitatorLockContract): object is BoardObject;
export function facilitatorLockTargetSql(payload: string, contract: FacilitatorLockContract): string;
