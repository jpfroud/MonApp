import type { BoardObject, Point } from '../src/model';

export function departurePoint(object: BoardObject, linkedObject: (id: string) => BoardObject | undefined): Point;
