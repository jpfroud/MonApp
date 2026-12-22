import type { BoardObject } from './model';
import { connectionLineBounds, isConnectionLine } from './connection-line.ts';
import type { PageArea } from './pdf-page-tiles.ts';
import { withOutsideLabel } from './shape-geometry.ts';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';

// Un contour ou un arrondi peut dépasser d’une unité sans que rien ne manque au lecteur.
const tolerance = 1;

/** Objets qu’un export par zone ne montre pas en entier : posés à côté, à cheval sur un bord, ou dans une zone écartée. */
export function objectsOutsidePages(objects: readonly BoardObject[], pages: readonly PageArea[]): BoardObject[] {
  const indexed = new Map(objects.map(object => [object.id, object]));
  return objects.filter(object => {
    if (object.opacity === 0) return false;
    const box = isConnectionLine(object) ? connectionLineBounds(object, indexed) : withOutsideLabel(object, rotatedShapeBounds(object));
    return !pages.some(page => box.x >= page.x - tolerance && box.y >= page.y - tolerance
      && box.x + box.w <= page.x + page.w + tolerance && box.y + box.h <= page.y + page.h + tolerance);
  });
}

export function outsidePagesText(count: number): string {
  return count > 1 ? `${count} objets restent en dehors du fichier.` : 'un objet reste en dehors du fichier.';
}
