import type { BoardObject } from '../src/model';

export const plannerLimit: number;
export function isPlanner(object: BoardObject | undefined): boolean;
export function isPlannerColumn(object: BoardObject | undefined): boolean;
export function columnFloor(frame: { points?: readonly { x: number; y: number }[] }): number;
export function columnTag(text: string | undefined): string | null;
export function newPlanner(origin: { x: number; y: number }, makeId: () => string, names?: readonly string[], title?: string): { zone: BoardObject; columns: BoardObject[] };
export function nextColumn(zone: BoardObject, columns: readonly BoardObject[], id: string, text: string): BoardObject;
export function plannersOf(frames: readonly BoardObject[]): { zone: BoardObject; columns: BoardObject[] }[];
