export interface BoardTag { label: string; color?: string }
/** Modification portée par une opération d’étiquettes ; l’annuler revient à échanger les deux listes. */
export interface BoardTagsChange { expected: BoardTag[]; next: BoardTag[] }

export const boardTagLimit: 200;
export function boardTag(value: unknown): BoardTag | null;
export function boardTagList(value: unknown, limit?: number): BoardTag[] | null;
export function boardTagsChange(value: unknown): BoardTagsChange | null;
export function boardTagColors(tags: readonly BoardTag[]): Map<string, string>;
export function carriedTagColors(tags: readonly BoardTag[], objects: readonly { tags?: string[] }[]): BoardTag[];
export function changeBoardTags(tags: readonly BoardTag[], change: BoardTagsChange, inUse: (key: string) => boolean):
  { tags: readonly BoardTag[] } | { conflict: true } | { limit: true };
