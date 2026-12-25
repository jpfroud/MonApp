import { useMemo, useRef } from 'react';
import { places } from './canvas-bounds.ts';
import { isConnectionLine } from './connection-line.ts';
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
  const unaimed = new WeakMap<Point, 'beside' | 'apart' | 'under'>();
  const still = () => undefined;

  /** Pose `make` autour de `point`. `show`, à appeler une fois l’ajout accepté, amène la vue sur ce qui n’y tenait plus. */
  function land<Made>(point: Point, make: (at: Point) => Made, boxes: (made: Made) => readonly BoardObject[], within?: Place): { made: Made; show: () => void } {
    const made = make(point);
    const objects = unaimed.has(point) ? boxes(made) : [];
    if (!objects.length) return { made, show: still };
    const { objects: scene, covers, view, limit, spacing, show } = around();
    const laid = places(objects);
    const box = selectionBounds(laid);
    const shown = view();
    // La personne a déplacé sa vue pendant la lecture d’un fichier : il arrive là où elle l’a demandé, sans la ramener.
    const seen = shown && inside(shown, { ...point, w: 0, h: 0 }) ? shown : undefined;
    const corner = unaimedPlace(scene(), box, { view: seen, limit: within ?? limit(), spacing: spacing(), covers: covers(), apart: unaimed.get(point) === 'apart', aimed: unaimed.get(point) === 'under', lines: laid.filter((_, index) => isConnectionLine(objects[index])), zones: objects.some(({ type }) => type === 'frame') });
    const [dx, dy] = [corner.x - box.x, corner.y - box.y];
    let landed = made;
    if (dx || dy) {
      const at = { x: point.x + dx, y: point.y + dy };
      landed = make(at);
      // `make` a pu ramener lui-même la première place dans le canevas : l’écart se rattrape une fois.
      const reached = selectionBounds(places(boxes(landed)));
      const [missX, missY] = [corner.x - reached.x, corner.y - reached.y];
      if (Math.abs(missX) > 0.5 || Math.abs(missY) > 0.5) landed = make({ x: at.x + missX, y: at.y + missY });
    }
    return { made: landed,
      show: seen && (dx || dy) && !inside(seen, { ...box, ...corner }) ? () => show({ ...box, ...corner }) : still };
  }

  return {
    land,
    /** Ce point n’a pas été visé. */
    unaimed(point: Point) { unaimed.set(point, 'beside'); return point; },
    /** Point d’un fichier importé : il se pose à part, hors de toute zone et de tout tableau. */
    imported(point: Point) { unaimed.set(point, 'apart'); return point; },
    /** Point sous la souris d’un collage au clavier : il se respecte, sauf pour cacher un contenu de même taille, comme l’original ou la copie d’avant. */
    underMouse(point: Point) { unaimed.set(point, 'under'); return point; },
    isUnderMouse: (point: Point) => unaimed.get(point) === 'under',
    isUnaimed: (point: Point) => unaimed.has(point),
    /** Milieu d’un cadre de cette taille. */
    room: (point: Point, w: number, h: number, type: BoardObject['type'] = 'rect', within?: Place) => land(point, at => at, at => [{ id: '', type, x: at.x - w / 2, y: at.y - h / 2, w, h }], within),
  };
}

export function useUnaimedLanding(around: Surroundings) {
  const latest = useRef(around);
  latest.current = around;
  return useMemo(() => createUnaimedLanding(() => latest.current), []);
}
