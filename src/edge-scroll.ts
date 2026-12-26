import type { Point } from './model';

/** Largeur de la bande, le long de chaque bord du canevas, où un geste fait suivre la vue. */
const reach = 40;
const fastest = 900;
/** Un passage rapide près du bord ne déplace pas la vue. */
export const edgeScrollDelay = 180;

export interface LeftEdges { left: boolean; right: boolean; top: boolean; bottom: boolean }

/** Un geste commencé près d’un bord ne le suit qu’après s’en être éloigné : prendre un objet placé là ne bouge pas la vue. */
export function leaveEdges(left: LeftEdges | undefined, { x, y }: Point, { width, height }: { width: number; height: number }): LeftEdges {
  return { left: left?.left || x >= reach, right: left?.right || x <= width - reach,
    top: left?.top || y >= reach, bottom: left?.bottom || y <= height - reach };
}

const pull = (gap: number, open: boolean) => open && gap < reach ? fastest * (Math.min(reach, reach - gap) / reach) ** 2 : 0;

/** Déplacement du contenu à l’écran, en pixels par seconde : nul loin des bords, plus vif à mesure que le pointeur s’en approche. */
export function edgeScrollSpeed({ x, y }: Point, { width, height }: { width: number; height: number }, left: LeftEdges): Point {
  return { x: pull(x, left.left) - pull(width - x, left.right), y: pull(y, left.top) - pull(height - y, left.bottom) };
}
