import { rotateShapePoint } from '../server/shape-rotation.mjs';
import { objectBodyFill } from './canvas-object-style.ts';
import type { BoardObject, Point, StickyGeometry } from './model';
import { defaultStickyDimensions, stickyFormat, stickySize } from './sticky-appearance.ts';

/** Une note et demie : à côté d’une série, sans la toucher, la note neuve en fait encore partie. */
const radius = defaultStickyDimensions.h * 1.5;
/** D’une zone à l’autre, seule une note presque touchée compte : une colonne vide n’est pas la suite de sa voisine. */
const radiusAcross = defaultStickyDimensions.h / 2;

type StickyContext = {
  isVisible: (object: BoardObject) => boolean;
  linkedCopyIds?: ReadonlySet<string>;
  /** Vrai pour une zone libre : ses post-it sont des voisins comme ceux du tableau. Une grille garde les siens pour elle. */
  isFreeArea?: (id: string) => boolean;
  grid?: { id: string; roundNotes: boolean; noteAppearance: boolean };
  size?: StickyGeometry;
};

export function nearbyStickyPaper(point: Point, ordered: readonly BoardObject[], context: StickyContext):
  (StickyGeometry & { color: string }) | undefined {
  const holder = ({ frameParentId }: BoardObject) => frameParentId && !context.isFreeArea?.(frameParentId) ? frameParentId : undefined;
  const inside = (area: BoardObject) => area.type === 'frame' && point.x >= area.x && point.x <= area.x + area.w && point.y >= area.y && point.y <= area.y + area.h;
  const here = ordered.filter(inside).at(-1)?.id;
  let nearest: BoardObject | undefined;
  let distanceSquared = radius * radius;
  // Paint order is back to front. On a tie the last painted paper wins.
  for (const note of ordered) {
    if (note.type !== 'sticky' || note.opacity === 0 || holder(note) !== context.grid?.id
      || context.linkedCopyIds?.has(note.id) || !context.isVisible(note)) continue;
    const local = rotateShapePoint(note, point, true);
    const dx = Math.max(note.x - local.x, 0, local.x - note.x - note.w);
    const dy = Math.max(note.y - local.y, 0, local.y - note.y - note.h);
    const squared = dx * dx + dy * dy;
    if (squared <= distanceSquared && ((note.frameParentId ?? undefined) === here || squared <= radiusAcross * radiusAcross)) {
      nearest = note;
      distanceSquared = squared;
    }
  }
  if (!nearest) return;
  const format = stickyFormat(nearest);
  const { w, h } = context.size ?? stickySize(format, 'original');
  const { grid } = context;
  const round = format === 'round' && (!grid || grid.roundNotes && (w === h || grid.noteAppearance));
  return { color: objectBodyFill(nearest), w, h, ...(round && { shape: 'ellipse' }) };
}
