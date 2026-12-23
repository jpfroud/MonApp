import { useMemo, useRef } from 'react';
import { places } from './canvas-bounds.ts';
import { selectionBounds } from './selection-scale.ts';
import { inside, unaimedPlace } from './unaimed-place.ts';
import type { Place } from './free-place.ts';
import type { BoardObject, Point } from './model';

type Surroundings = {
  objects: () => readonly BoardObject[];
  covers: () => readonly BoardObject[];
  /** Partie du tableau que l’on voit. */
  view: () => Place | undefined;
  limit: () => Place | undefined;
  spacing: () => number;
  show: (box: Place) => void;
};
export type Landing = ReturnType<typeof createUnaimedLanding>;

/**
 * Distingue un point choisi du milieu de la vue, pris faute de mieux. Le premier se respecte ; autour du second, le contenu cherche une
 * place libre au moment où il se pose, même si un fichier a mis du temps à se lire.
 */
export function createUnaimedLanding(around: () => Surroundings) {
  const unaimed = new WeakSet<Point>();
  const still = () => undefined;

  /** Pose `make` autour de `point`. `show`, à appeler une fois l’ajout accepté, amène la vue sur ce qui n’y tenait plus. */
  function land<Made>(point: Point, make: (at: Point) => Made, boxes: (made: Made) => readonly BoardObject[]): { made: Made; show: () => void } {
    const made = make(point);
    const objects = unaimed.has(point) ? boxes(made) : [];
    if (!objects.length) return { made, show: still };
    const { objects: scene, covers, view, limit, spacing, show } = around();
    const box = selectionBounds(places(objects));
    const shown = view();
    // La personne a déplacé sa vue pendant la lecture d’un fichier : il arrive là où elle l’a demandé, sans la ramener.
    const seen = shown && inside(shown, { ...point, w: 0, h: 0 }) ? shown : undefined;
    const corner = unaimedPlace(scene(), box, { view: seen, limit: limit(), spacing: spacing(), covers: covers(), zones: objects.some(({ type }) => type === 'frame') });
    const [dx, dy] = [corner.x - box.x, corner.y - box.y];
    return { made: dx || dy ? make({ x: point.x + dx, y: point.y + dy }) : made,
      show: seen && (dx || dy) && !inside(seen, { ...box, ...corner }) ? () => show({ ...box, ...corner }) : still };
  }

  return {
    land,
    /** Ce point n’a pas été visé. */
    unaimed(point: Point) { unaimed.add(point); return point; },
    isUnaimed: (point: Point) => unaimed.has(point),
    /** Milieu d’un cadre de cette taille. */
    room: (point: Point, w: number, h: number, type: BoardObject['type'] = 'rect') => land(point, at => at, at => [{ id: '', type, x: at.x - w / 2, y: at.y - h / 2, w, h }]),
  };
}

export function useUnaimedLanding(around: Surroundings) {
  const latest = useRef(around);
  latest.current = around;
  return useMemo(() => createUnaimedLanding(() => latest.current), []);
}
