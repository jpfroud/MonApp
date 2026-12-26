type Box = { x: number; y: number; w: number; h: number };
/** Objet posé sous les post-it d’une grille. */
export type GridOther = Box & { id: string; type: string; rotation?: number; rotationActive?: boolean; turned?: boolean; groupId?: string | null; frameParentId?: string | null; mindMapParentId?: string | null };
export function layoutGridArea(
  /** `points` porte la hauteur commune des colonnes d’un planificateur. */
  frame: { x: number; y: number; w: number; points?: { x: number; y: number }[] },
  notes: readonly { id: string; w: number; h: number }[],
  others?: readonly GridOther[],
): { w: number; h: number; placements: { id: string; x: number; y: number }[]; below: number };
export function gridColumns(frame: { w: number }, notes: readonly { w: number }[]): number;
export const gridAreaLimit: number;
export function otherBox(object: Omit<GridOther, 'id'>): Box;
export function fitsUnderGrid(object: { type: string }): boolean;
export function keptBelow<T extends GridOther>(others: readonly T[], below: number): T[];
export function carriedOthers<T extends GridOther>(others: readonly T[], from: { x: number; below: number }, to: { x: number; below: number }): T[];
export function gatheredOthers<T extends GridOther>(others: readonly T[], below: number): T[];
export function othersUnderGrid<T extends GridOther>(frame: Parameters<typeof layoutGridArea>[0], notes: Parameters<typeof layoutGridArea>[1],
  others: readonly T[], places: readonly { id: string; x: number; y: number }[]): T[];
export function widthOfOthers(frame: { x: number }, others: readonly GridOther[]): number;
export function insideGrid(frame: { x: number; w: number }, box: Pick<Box, 'x' | 'w'>): number | undefined;
export function underOthers(below: number, others: readonly GridOther[]): number;
