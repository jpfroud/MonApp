import { copySceneWithIds, describedGrids, detachExternalLinks, type ClipboardScene } from './clipboard.ts';
import { connectionLineBounds, isConnectionLine } from './connection-line.ts';
import { areaContentSelection } from './frame-layout.ts';
import { freedGridArea } from './grid-area.ts';
import type { BoardObject, Point } from './model';
import { plural, t } from './i18n/text.ts';

type Extents = { left: number; top: number; right: number; bottom: number };

const maxGroups = 100;
const maxObjects = 200;
const maxTitleLength = 80;
const coordinateLimit = 1e8;
const dimensionLimit = 1e6;
const boardGap = 120;
const copyGap = 80;

function extents(objects: readonly BoardObject[], resolved?: ReadonlyMap<string, BoardObject>): Extents {
  const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const object of objects) {
    const drawn = resolved && isConnectionLine(object) ? connectionLineBounds(object, resolved) : object;
    bounds.left = Math.min(bounds.left, object.x, drawn.x);
    bounds.top = Math.min(bounds.top, object.y, drawn.y);
    bounds.right = Math.max(bounds.right, object.x + object.w, drawn.x + drawn.w);
    bounds.bottom = Math.max(bounds.bottom, object.y + object.h, drawn.y + drawn.h);
  }
  return bounds;
}

function groupGrid(scene: Extents, contents: Extents, count: number) {
  const width = contents.right - contents.left;
  const height = contents.bottom - contents.top;
  const idealColumns = Math.ceil(Math.sqrt(count));
  const choices = Array.from({ length: count }, (_, index) => index + 1)
    .sort((left, right) => Math.abs(left - idealColumns) - Math.abs(right - idealColumns));

  // Keep the visible footprint inside the coordinate range, including its edges.
  const limit = coordinateLimit - 1;
  const origins = (position: number, size: number) => Math.max(-limit, Math.min(limit - size, position));
  for (const columns of choices) {
    const rows = Math.ceil(count / columns);
    const gridWidth = width * columns + copyGap * (columns - 1);
    const gridHeight = height * rows + copyGap * (rows - 1);
    if (gridWidth > 2 * limit || gridHeight > 2 * limit) continue;
    const alignedX = origins(contents.left, gridWidth);
    const alignedY = origins(contents.top, gridHeight);
    const sites: Point[] = [
      { x: scene.right + boardGap, y: alignedY },
      { x: alignedX, y: scene.bottom + boardGap },
      { x: scene.left - boardGap - gridWidth, y: alignedY },
      { x: alignedX, y: scene.top - boardGap - gridHeight },
    ];
    const site = sites.find(({ x, y }) => x >= -limit && y >= -limit && x + gridWidth <= limit && y + gridHeight <= limit);
    if (site) return Array.from({ length: count }, (_, index) => ({
      x: site.x + index % columns * (width + copyGap), y: site.y + Math.floor(index / columns) * (height + copyGap),
    }));
  }
  throw new Error(t('Les copies dépasseraient les limites du tableau. Réduisez le nombre de groupes ou rapprochez les objets du centre.'));
}

function groupTitle(title: string | undefined, number: number) {
  const suffix = ` · ${t('Groupe {number}', { number })}`;
  const source = title?.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/gu, ' ').trim() || t('Zone');
  return source.slice(0, maxTitleLength - suffix.length).replace(/[\ud800-\udbff]$/u, '').trimEnd() + suffix;
}

export function buildBreakoutFrameCopies(scene: readonly BoardObject[], sourceId: string, count: number,
  { textFormats = [], tables, shapeLabels = false }: Partial<Pick<ClipboardScene, 'textFormats' | 'tables'>> & { shapeLabels?: boolean } = {}): {
  objects: BoardObject[]; frameIds: string[]; textFormats: ClipboardScene['textFormats']; tables?: ClipboardScene['tables']; gridAreas?: ClipboardScene['gridAreas'];
} {
  if (!Number.isInteger(count) || count < 2 || count > maxGroups) {
    throw new Error(t('Choisissez entre 2 et {maxGroups} groupes.', { maxGroups }));
  }
  const indexed = new Map(scene.map(object => [object.id, object]));
  const source = indexed.get(sourceId);
  if (source?.type !== 'frame' || source.frameParentId != null) {
    throw new Error(t('Sélectionnez une zone principale du tableau pour créer les groupes.'));
  }

  const branch = areaContentSelection(scene, [source.id]);
  const allowed = Math.min(maxGroups, Math.floor(maxObjects / branch.length));
  if (count > allowed) {
    const guidance = allowed < 2 ? t('Allégez le contenu de la zone avant de le copier.') : t('Choisissez au plus {allowed} groupes pour cette zone.', { allowed });
    throw new Error(t('La création de groupes accepte au plus {maxObjects} objets, zones comprises. {guidance}', { maxObjects, guidance }));
  }
  // Un groupe travaille dans une zone libre : seules les grilles posées dedans restent des grilles.
  const { objects: detached, gridAreas } = describedGrids(detachExternalLinks(branch, id => indexed.get(id))
    .map(object => object.id === source.id ? freedGridArea(object) : object));
  if (detached.some(object => object.w > dimensionLimit || object.h > dimensionLimit)) {
    throw new Error(t('Une copie dépasserait la taille autorisée. Rapprochez les extrémités des connexions longues de la zone.'));
  }
  const raw = extents(detached);
  const footprint = extents(detached, new Map(detached.map(object => [object.id, object])));
  const placements = groupGrid(extents(scene, indexed), footprint, count);
  const origin = { x: (raw.left + raw.right) / 2 - footprint.left, y: (raw.top + raw.bottom) / 2 - footprint.top };
  const objects: BoardObject[] = [];
  const copiedFormats: ClipboardScene['textFormats'] = [];
  const copiedGrids: NonNullable<ClipboardScene['gridAreas']> = [];
  const copiedTables: NonNullable<ClipboardScene['tables']> = [];
  const frameIds: string[] = [];
  const portable = { objects: detached, textFormats, tables, gridAreas };
  for (const [index, placement] of placements.entries()) {
    const { scene: copies, ids } = copySceneWithIds(portable, { x: placement.x + origin.x, y: placement.y + origin.y }, { shapeLabels });
    const frame = copies.objects.find(object => object.id === ids.get(source.id))!;
    frame.text = groupTitle(source.text, index + 1);
    frameIds.push(frame.id);
    objects.push(...copies.objects);
    copiedFormats.push(...copies.textFormats);
    copiedGrids.push(...copies.gridAreas ?? []);
    copiedTables.push(...copies.tables ?? []);
  }
  return { objects, frameIds, textFormats: copiedFormats, ...(copiedTables.length && { tables: copiedTables }), ...(copiedGrids.length && { gridAreas: copiedGrids }) };
}
