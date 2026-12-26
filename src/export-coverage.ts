import type { BoardObject } from './model';
import { connectionLineBounds, isConnectionLine } from './connection-line.ts';
import { frameContentSelection } from './frame-layout.ts';
import { isPlanner, plannersOf } from '../server/planner.mjs';
import type { PageArea } from './pdf-page-tiles.ts';
import { withOutsideLabel } from './shape-geometry.ts';
import { frameBox, frameTitleBox, shownFrame } from '../server/frame-appearance.mjs';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';
import { plural } from './i18n/text.ts';

// Un contour ou un arrondi peut dépasser d’une unité sans que rien ne manque au lecteur.
const tolerance = 1;
// Une zone ne s’imbrique pas au-delà de douze niveaux ; la marge arrête une boucle dans des données abîmées.
const deepestBranch = 64;

const visible = (object: BoardObject) => object.opacity !== 0;

/** Espace occupé à l’écran, titre d’une zone et texte sorti d’une forme compris. */
export function shownBox(object: BoardObject, indexed: ReadonlyMap<string, BoardObject>): PageArea {
  if (isConnectionLine(object)) return connectionLineBounds(object, indexed);
  const box = withOutsideLabel(object, rotatedShapeBounds(shownFrame(object)));
  if (object.type !== 'frame' || object.frameTitleHidden || !object.text?.trim()) return box;
  const top = Math.min(box.y, frameTitleBox(object, object.fontSize ?? 14).y);
  return { ...box, y: top, h: box.y + box.h - top };
}

/** Objets qu’un export par zone ne montre pas en entier : posés à côté, à cheval sur un bord, ou dans une zone écartée. */
export function objectsOutsidePages(objects: readonly BoardObject[], frames: readonly (PageArea & { id?: string })[]): BoardObject[] {
  const indexed = new Map(objects.map(object => [object.id, object]));
  // Le titre d’une zone exportée se lit dans le signet de sa page.
  const exported = new Set(frames.map(frame => frame.id));
  const pages = frames.map(frame => frameBox(frame));
  return objects.filter(object => {
    if (!visible(object) || exported.has(object.id)) return false;
    const box = shownBox(object, indexed);
    return !pages.some(page => box.x >= page.x - tolerance && box.y >= page.y - tolerance
      && box.x + box.w <= page.x + page.w + tolerance && box.y + box.h <= page.y + page.h + tolerance);
  });
}

/** Objets absents d’une version modifiable : elle n’emporte que le contenu rattaché aux zones, pas ce qui est seulement posé dessus. */
export function objectsOutsideBranches(objects: readonly BoardObject[], frames: readonly Pick<BoardObject, 'id'>[]): BoardObject[] {
  const parents = new Map(objects.map(object => [object.id, object.frameParentId]));
  const kept = new Set(frames.map(frame => frame.id));
  // Un planificateur emporte ses colonnes, sans qu’elles lui soient rattachées.
  if (objects.some(isPlanner)) for (const { zone, columns } of plannersOf(objects.filter(object => object.type === 'frame'))) for (const { id } of columns) parents.set(id, zone.id);
  return objects.filter(object => {
    let id: string | null | undefined = object.id;
    for (let level = 0; id != null && level < deepestBranch; level++) {
      if (kept.has(id)) return false;
      id = parents.get(id);
    }
    return visible(object);
  });
}

/** Objets posés sur des zones choisies sans en faire partie : l’export de ces zones ne les prend pas. */
export function objectsLaidOver(objects: readonly BoardObject[], frames: readonly BoardObject[]): BoardObject[] {
  const indexed = new Map(objects.map(object => [object.id, object]));
  const content = new Set(frameContentSelection(objects, frames.map(frame => frame.id)).map(object => object.id));
  const pages = frames.map(frame => frameBox(frame));
  return objects.filter(object => {
    if (!visible(object) || object.type === 'frame' || content.has(object.id)) return false;
    const box = shownBox(object, indexed);
    return pages.some(page => box.x < page.x + page.w && page.x < box.x + box.w && box.y < page.y + page.h && page.y < box.y + box.h);
  });
}

export function outsidePagesText(count: number): string {
  return plural(count, 'un objet reste en dehors du fichier.', '{count} objets restent en dehors du fichier.', { count });
}

export function laidOverText(count: number): string {
  return plural(count, 'Un objet posé sur ces zones sans en faire partie n’y figure pas.', '{count} objets posés sur ces zones sans en faire partie n’y figurent pas.', { count });
}

/** Une copie liée ne livre jamais le contenu d’un autre tableau : l’export le dit au lieu de le laisser découvrir. */
export function linkedCopiesText(count: number): string {
  return plural(count, 'Une copie liée figure sans son contenu.', '{count} copies liées figurent sans leur contenu.', { count });
}
