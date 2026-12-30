import type { BoardObject } from '../src/model';
import type { BoardLabelTextFormat } from './board-rich-text.mjs';

export const largeSceneLimits: Readonly<{ ordinary: number; objects: number; apart: number }>;
export function isPlainObject(object: object): boolean;
export function withoutArea<T extends object>(object: T): Omit<T, 'frameParentId'>;
export function objectsApart(objects: readonly BoardObject[], textFormats?: readonly { objectId: string; format: BoardLabelTextFormat }[]): number;
