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
type FrameLook = Pick<BoardObject, 'type' | 'shape' | 'gridArea' | 'frameTitleHidden' | 'fontSize'>;
type FrameRectangle = { x: number; y: number; w: number; h: number };
export const newFrameStyle: { readonly shape: 'rectangle'; readonly fill: '#ffffff'; readonly fontSize: 36; readonly fontWeight: 'bold' };
export const newFrameTitleBottom: number;
export const newFrameTitleRoom: number;
export function frameTitleInside(object: Pick<BoardObject, 'type' | 'shape'>): boolean;
export function gridTitleBand(object: FrameLook): number;
export function frameBox(object: Partial<FrameLook> & FrameRectangle): FrameRectangle;
export function titledFrameBox(object: BoardObject): FrameRectangle;
export function shownFrame<T extends FrameLook & FrameRectangle>(object: T): T;
export function frameContentTop(object: Partial<FrameLook> & FrameRectangle): number;
export function frameAppearance(object: BoardObject): FrameAppearance;
export const mostDashes: number;
export function boundedDash(dash: number[], length: number): number[];
export function frameOutlineDash(pattern: LinePattern, strokeWidth: number, length: number): number[];
export function frameTitleBox(object: BoardObject, fontSize: number): { x: number; y: number; width: number; height: number };
export function frameTitleText(text?: string): string;
export function omitDefaultFrameAppearance(object: Pick<BoardObject, 'type' | 'frameTitleHidden' | 'linePattern'>): void;
