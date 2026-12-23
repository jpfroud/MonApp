import type { BoardObject } from '../src/model';

export const frameHierarchyLimits: Readonly<{ depth: number; members: number }>;
export function validateFrameHierarchyArchive(objects: readonly BoardObject[]): void;
export function frameRootFrames(objects: readonly BoardObject[]): BoardObject[];
