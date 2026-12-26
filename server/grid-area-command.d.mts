import type { BoardObject } from '../src/model';

export type GridNoteAppearance = Partial<Pick<BoardObject,
  'color' | 'fill' | 'stroke' | 'strokeWidth' | 'textColor' | 'fontWeight' | 'fontStyle' | 'textAlign' | 'fontSize'
>> & { shape?: 'ellipse' | 'rounded-rectangle' };

export const gridAreaRequestLimit: number;
export function gridNoteAppearance(object: Partial<BoardObject>): GridNoteAppearance;
export function needsGridNoteAppearance(object: Partial<BoardObject>): boolean;
export function gridAreaPlanInput(input: unknown): unknown;
