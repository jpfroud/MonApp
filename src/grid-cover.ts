import type { BoardObject } from './model';
import { frameBox } from '../server/frame-appearance.mjs';
import { carriedOthers, gridAreaLimit, layoutGridArea, widthOfOthers } from '../server/grid-area-layout.mjs';
import { readingOrder } from './area-layout.ts';
import type { AreaScene } from './frame-layout';
import { canOrganizeGridNote, gridAreaInsertionIndex, isGridArea, type GridAreaObject } from './grid-area.ts';
import { othersOf, overGrid } from './grid-others.ts';
import { isPlannerColumn } from './planner.ts';

type Box = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
export type GridCover = {
  /** Ordre de la grille avec les post-it pris, chacun près de l’endroit où il était. */
  noteIds: string[];
  takenIds: Set<string>;
  /** Vrai quand des post-it restent dehors parce que la grille est pleine. */
  crowded: boolean;
};

const holds = (frame: Box, box: Box) =>
  box.x >= frame.x && box.y >= frame.y && box.x + box.w <= frame.x + frame.w && box.y + box.h <= frame.y + frame.h;

/**
 * Post-it que prend une grille posée à cette place : ceux dont le milieu tombe dedans, comme pour un post-it lâché seul, et pour une
 * grille vide ceux qu’elle recouvre d’au moins un quart. Rangés, ils
 * l’agrandissent : ceux qu’elle recouvrirait alors entrent aussi, et rien ne reste caché dessous. Un post-it d’une autre zone y reste,
 * sauf si cette zone contient la grille ; un post-it que le plan masque aussi. Une colonne de planificateur revient à son rang : elle
 * ne prend rien. La hauteur se recalcule : à une autre largeur, les post-it se rangent autrement.
 */
export function coveredByGrid(scene: AreaScene, placed: GridAreaObject, shown: (id: string) => boolean = () => true): GridCover {
  const own = placed.gridArea.noteIds.flatMap(id => scene.objects.get(id) ?? []);
  if (isPlannerColumn(placed)) return { noteIds: own.map(({ id }) => id), takenIds: new Set(), crowded: false };
  const before = scene.objects.get(placed.id) ?? placed;
  const others = othersOf(scene.objects.values(), placed.id);
  const { below } = layoutGridArea(before, own);
  const frame = { ...placed, w: Math.max(placed.w, Math.min(before.w, widthOfOthers(before, others))) };
  const layout = (notes: BoardObject[]) => layoutGridArea(frame, notes,
    carriedOthers(others, { x: before.x, below }, { x: frame.x, below: layoutGridArea(frame, notes).below }));
  const start = layout(own);
  const grid = { ...frame, w: start.w, h: start.h };
  const places = new Map(start.placements.map(place => [place.id, place]));
  const ranged = own.map(note => ({ ...note, ...places.get(note.id) }));
  const seen = frameBox(grid);
  const candidates = readingOrder([...scene.objects.values()].filter(note => {
    if (!canOrganizeGridNote(note) || !shown(note.id) || note.frameParentId === grid.id || !scene.unitOf.get(note.id)?.eligible) return false;
    const parent = note.frameParentId ? scene.objects.get(note.frameParentId) : undefined;
    if (note.frameParentId && (!parent || isGridArea(parent) || parent.locked || !holds(parent, seen))) return false;
    return !scene.frames.some(frame => frame !== parent && frame.w * frame.h < seen.w * seen.h && holds(frame, note));
  }));
  const taken = new Set<BoardObject>();
  let crowded = false;
  let order = own;
  // Vide, une grille n’a que la hauteur d’une rangée basse : posée entre deux post-it, elle n’en atteindrait aucun milieu.
  const reach = (note: BoardObject) => overGrid(grid, note) || !own.length && note.x + note.w / 2 >= seen.x && note.x + note.w / 2 <= seen.x + seen.w
    && Math.min(note.y + note.h, seen.y + seen.h) - Math.max(note.y, seen.y) >= note.h / 4;
  let covers = reach;
  for (let grew = true; grew;) {
    grew = false;
    for (const note of candidates) {
      if (taken.has(note) || !covers(note)) continue;
      if (own.length + taken.size >= gridAreaLimit) { crowded = true; break; }
      taken.add(note);
      grew = true;
    }
    if (!grew) break;
    const entering = Array.from({ length: own.length + 1 }, (): BoardObject[] => []);
    for (const note of candidates) {
      if (taken.has(note)) entering[gridAreaInsertionIndex(ranged, { x: note.x + note.w / 2, y: note.y + note.h / 2 })].push(note);
    }
    order = entering.flatMap((notes, index) => [...notes, ...own.slice(index, index + 1)]);
    const { w, h } = layout(order);
    const grown = { x: grid.x, y: grid.y, w: Math.max(w, grid.w), h: Math.max(h, grid.h) };
    // Seul ce que gagne la grille, à droite ou en bas, prend au-delà du milieu.
    covers = note => {
      const [x, y] = [note.x + note.w / 2, note.y + note.h / 2];
      return reach(note)
        || x >= grown.x && x <= grown.x + grown.w && note.y < grown.y + grown.h && note.y + note.h > grid.y + grid.h && grown.h > grid.h
        || y >= grown.y && y <= grown.y + grown.h && note.x < grown.x + grown.w && note.x + note.w > grid.x + grid.w && grown.w > grid.w;
    };
  }
  return { noteIds: order.map(({ id }) => id), takenIds: new Set([...taken].map(({ id }) => id)), crowded };
}
