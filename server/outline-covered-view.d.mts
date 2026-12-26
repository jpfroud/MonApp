import type { BoardObject } from '../src/model';

/** Étape du plan masquée par l’animation. La génération distingue un objet supprimé puis rétabli. */
export type OutlineCover = { id: string; generation: number };
export type CoveredView = { hidden: ReadonlySet<string>; panels: BoardObject[] };
export const hiddenStepLabel: string;
export function shownPlace(object: BoardObject): { x: number; y: number; w: number; h: number };
export function coveredView(objects: BoardObject[], covers: readonly Pick<OutlineCover, 'id'>[] | undefined): CoveredView;
export function concealCovered(objects: BoardObject[], covers: readonly OutlineCover[] | undefined, scene?: BoardObject[]): {
  hidden: ReadonlySet<string>; names: ReadonlyMap<string, string>; objects: BoardObject[] };
