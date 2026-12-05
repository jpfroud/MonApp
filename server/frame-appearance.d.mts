import type { BoardObject, LinePattern } from '../src/model';

export type FrameAppearance = {
  fill: string;
  stroke: string;
  strokeWidth: number;
  linePattern: LinePattern;
  fontSize: number;
  frameTitleHidden: boolean;
};
export const frameAppearanceProperties: readonly (keyof FrameAppearance)[];
export function frameAppearance(object: BoardObject): FrameAppearance;
export function frameOutlineDash(pattern: LinePattern, strokeWidth: number): number[];
export function frameTitleBox(object: BoardObject, fontSize: number): { x: number; y: number; width: number; height: number };
export function omitDefaultFrameAppearance(object: Pick<BoardObject, 'type' | 'frameTitleHidden' | 'linePattern'>): void;
