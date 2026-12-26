import { videoTileColors } from './board-video-tile.ts';
import { bpmnObjectGeometry } from './bpmn-shape.ts';
import { canvasInk, objectBodyFill, textStyle } from './canvas-object-style.ts';
import { isConnectionLine } from './connection-line.ts';
import type { BoardObject } from './model';
import { stickyBorderInk } from './sticky-appearance.ts';

const lineInk = '#8065e9';

/**
 * Ce qu’un objet montre tant que personne n’a choisi ses couleurs, son contour ou son alignement. Annuler un premier choix écrit
 * cette valeur en clair : l’objet doit se revoir comme avant.
 */
export function restingStyle(object: BoardObject) {
  const { type } = object;
  // Une image n’a ni fond ni contour : lui en écrire un de couleur le ferait apparaître.
  const image = type === 'image';
  return {
    color: type === 'sticky' ? objectBodyFill(object) : type === 'text' ? canvasInk : lineInk,
    fill: image ? 'transparent' : type === 'video' ? videoTileColors.surface : objectBodyFill(object),
    stroke: type === 'sticky' ? stickyBorderInk(object) : image ? 'transparent' : type === 'video' ? videoTileColors.border
      : type === 'card' ? '#d7d9e9' : object.color ?? lineInk,
    strokeWidth: type === 'sticky' ? 1 : type === 'pen' || isConnectionLine(object) ? 2.5 : 1.8,
    // La légende d’une image est centrée.
    textAlign: image ? 'center' as const : textStyle(object, bpmnObjectGeometry(object) !== undefined).textAlign,
  };
}
