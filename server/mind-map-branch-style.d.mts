import type { BoardObject, LinePattern, LineArrow } from '../src/model';

export type MindMapBranchStyle = {
  stroke: string;
  strokeWidth: number;
  linePattern: LinePattern;
  lineStartArrow: LineArrow;
  lineEndArrow: LineArrow;
};

export const defaultMindMapBranchStyle: Readonly<MindMapBranchStyle>;
export const mindMapBranchStyleFields: readonly (keyof MindMapBranchStyle)[];
export function mindMapBranchStyle(node: Pick<BoardObject, 'mindMapBranchStyle'>): MindMapBranchStyle;
export function sameMindMapBranchStyle(first?: MindMapBranchStyle | null, second?: MindMapBranchStyle | null): boolean;
export function omitRootMindMapBranchStyle<T extends BoardObject>(node: T): T;
