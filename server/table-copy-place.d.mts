export const tableCopyGap: number;
export function tableCopyShift(tables: readonly { x: number; y: number; w: number; h: number; type: string }[],
  bounds?: { width: number; height: number } | null): { x: number; y: number };
