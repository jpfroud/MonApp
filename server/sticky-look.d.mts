import type { BoardObject } from '../src/model';

export type StickyLook = { w?: number; h?: number } & {
  [Field in 'fontSize' | 'fontWeight' | 'fontStyle' | 'textAlign' | 'textColor']: NonNullable<BoardObject[Field]> | null;
};
export const newStickySide: number;
export const stickyRectangleRatio: number;
export const stickyLookStyles: readonly (keyof StickyLook)[];
export function originalStickySize(note: Pick<BoardObject, 'shape' | 'w' | 'h'>): { w: number; h: number };
export function stickyLook(note: BoardObject, sized: boolean): StickyLook;
export function originalStickyLook(look: StickyLook, shape: BoardObject['shape']): StickyLook;
