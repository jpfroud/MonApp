type Frame = { id: string; x: number; y: number; w: number; h: number; frameParentId?: string | null };
/** Rang de dessin de chaque zone : après sa zone parente, et après toute zone plus grande qui l’entoure. */
export function frameLevels(frames: readonly Frame[]): Map<string, number>;
