import { bpmnShapeKinds, bpmnShapeLabels, isBpmnShape } from './bpmn-shape';
import type { ShapeKind } from './model';

export const shapeOptions: Record<ShapeKind, string> = {
  rectangle: 'Rectangle', 'rounded-rectangle': 'Rectangle arrondi', ellipse: 'Ellipse', triangle: 'Triangle',
  diamond: 'Losange', hexagon: 'Hexagone', star: 'Étoile',
  parallelogram: 'Parallélogramme', trapezoid: 'Trapèze', pentagon: 'Pentagone', chevron: 'Chevron', octagon: 'Octogone', 'block-arrow': 'Flèche pleine',
  ...bpmnShapeLabels,
};

export const shapeGroups: { label: string; values: ShapeKind[] }[] = [
  { label: 'Formes de base', values: ['rectangle', 'rounded-rectangle', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star'] },
  { label: 'Diagrammes', values: ['parallelogram', 'trapezoid', 'pentagon', 'chevron', 'octagon', 'block-arrow'] },
  { label: 'Processus BPMN', values: [...bpmnShapeKinds] },
];

export type ShapeChoice = { shape: ShapeKind; label: string; w: number; h: number };

const choice = (shape: ShapeKind, w: number, h: number, label = shapeOptions[shape]): ShapeChoice => ({ shape, label, w, h });
const bpmnSize = (shape: ShapeKind): [number, number] => shape === 'bpmn-task' || shape === 'bpmn-user-task' ? [160, 96] : [88, 88];

/** Formes du panneau de création, avec une taille de départ adaptée à chacune. */
export const shapeSections: { id: string; label: string; choices: ShapeChoice[] }[] = [
  { id: 'shapes', label: 'Formes', choices: [
    choice('ellipse', 128, 128, 'Cercle'), choice('rectangle', 128, 128, 'Carré'), choice('triangle', 136, 120), choice('diamond', 136, 136),
    choice('rounded-rectangle', 184, 104), choice('pentagon', 136, 130), choice('hexagon', 152, 128), choice('octagon', 128, 128),
    choice('star', 136, 132), choice('block-arrow', 160, 96), choice('chevron', 160, 96), choice('parallelogram', 176, 104),
  ] },
  { id: 'flowchart', label: 'Organigramme', choices: [
    choice('rectangle', 184, 104, 'Processus'), choice('diamond', 160, 128, 'Décision'), choice('rounded-rectangle', 176, 72, 'Début ou fin'),
    choice('parallelogram', 184, 104, 'Entrée ou sortie'), choice('trapezoid', 176, 96, 'Opération manuelle'), choice('hexagon', 176, 104, 'Préparation'),
  ] },
  { id: 'bpmn', label: 'Processus BPMN', choices: bpmnShapeKinds.map(shape => choice(shape, ...bpmnSize(shape))) },
];

export { isBpmnShape };
