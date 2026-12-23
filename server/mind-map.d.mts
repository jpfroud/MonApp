import type { BoardObject } from '../src/model';

export function validateMindMapCreation(object: BoardObject, readBoardObject: (id: string) => BoardObject | undefined,
  options?: { parentOf?: (id: string) => string | null | undefined; restored?: boolean }): void;
export function normalizeMindMapArchive(objects: BoardObject[], options?: { parentsFirst?: boolean }): BoardObject[];
