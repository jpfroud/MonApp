import type { BoardObject } from '../src/model';

export function isTextBackgroundColor(value: unknown): value is string;
export function isTextBackgroundTarget(object: BoardObject | undefined): object is BoardObject & { type: 'text' };
