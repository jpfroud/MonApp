/** `after` vaut `null` en tête de grille ; `index` sert quand ce post-it n’y est plus. */
export type GridPlace = { after: string | null; index: number };
type Box = { id: string; x: number; y: number; w: number; h: number };
export function settledGridOrder(noteIds: readonly string[], memberIds: readonly string[], places?: ReadonlyMap<string, GridPlace | undefined>): string[];
export function settleGridArea(grid: Box & { gridArea: { version: 1; noteIds: string[] } }, notes: readonly Box[], places?: ReadonlyMap<string, GridPlace | undefined>): {
  patch?: { w: number; h: number; gridArea: { version: 1; noteIds: string[] } };
  moves: { id: string; x: number; y: number }[];
};
