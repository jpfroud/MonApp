export function layoutGridArea(
  frame: { x: number; y: number; w: number },
  notes: readonly { id: string; w: number; h: number }[],
): { w: number; h: number; placements: { id: string; x: number; y: number }[] };
export const gridAreaLimit: number;
