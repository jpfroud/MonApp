import type { GridOther } from './grid-area-layout.mjs';
/** `after` vaut `null` en tête de grille ; `index` sert quand ce post-it n’y est plus. */
export type GridPlace = { after: string | null; index: number };
export function settledGridOrder(noteIds: readonly string[], memberIds: readonly string[], places?: ReadonlyMap<string, GridPlace | undefined>): string[];
type Grid = { id: string; x: number; y: number; w: number; h: number; gridArea: { version: 1; noteIds: string[] } };
export function contentOfArea<T extends { id: string; type: string; frameParentId?: string | null }>(objects: Iterable<T>, areaId: string): T[];
export function gridMembers<T extends { id: string; type: string; frameParentId?: string | null }>(members: readonly T[]): { notes: T[]; others: T[] };
export function gridBelow(grid: Grid, members: readonly GridOther[]): number;
export function settleGridArea(grid: Grid, members: readonly GridOther[], places?: ReadonlyMap<string, GridPlace | undefined>,
  options?: { before?: number; placed?: ReadonlySet<string> }): {
  patch?: { w: number; h: number; gridArea: { version: 1; noteIds: string[] } };
  moves: { id: string; x: number; y: number }[];
};
