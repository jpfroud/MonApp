/** `x` et `y` : centre du cadre, absents quand il est à l’origine. */
export type BoardCanvasBounds = { width: number; height: number; x?: number; y?: number };
export type BoardCanvasBoundsState = { version: number; bounds: BoardCanvasBounds | null };
export const minCanvasDimension: number;
export const maxCanvasDimension: number;
export function isBoardCanvasBounds(value: unknown): value is BoardCanvasBounds;
export function isBoardCanvasBoundsState(value: unknown): value is BoardCanvasBoundsState;
