import { bpmnShapeKinds, bpmnShapeLabels, isBpmnShape } from './bpmn-shape';
import { isFigure } from './figure-shapes';
import type { DrawnShape } from './model';

export const shapeOptions: Record<DrawnShape, string> = {
  rectangle: 'Rectangle', 'rounded-rectangle': 'Rectangle arrondi', ellipse: 'Ellipse', triangle: 'Triangle',
  diamond: 'Losange', hexagon: 'Hexagone', star: 'Étoile',
  parallelogram: 'Parallélogramme', trapezoid: 'Trapèze', pentagon: 'Pentagone', chevron: 'Chevron', octagon: 'Octogone', 'block-arrow': 'Flèche pleine',
  cylinder: 'Cylindre', cloud: 'Nuage',
  'bubble-round-left': 'Bulle ronde, pointe à gauche', 'bubble-round-right': 'Bulle ronde, pointe à droite',
  'bubble-square-left': 'Bulle carrée, pointe à gauche', 'bubble-square-right': 'Bulle carrée, pointe à droite',
  'bubble-thought-left': 'Bulle de pensée, à gauche', 'bubble-thought-right': 'Bulle de pensée, à droite',
  ...bpmnShapeLabels,
};

export const shapeGroups: { label: string; values: DrawnShape[] }[] = [
  { label: 'Formes de base', values: ['rectangle', 'rounded-rectangle', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star'] },
  { label: 'Diagrammes', values: ['parallelogram', 'trapezoid', 'pentagon', 'chevron', 'octagon', 'block-arrow', 'cylinder', 'cloud'] },
  { label: 'Bulles', values: ['bubble-round-left', 'bubble-round-right', 'bubble-square-left', 'bubble-square-right', 'bubble-thought-left', 'bubble-thought-right'] },
  { label: 'Processus BPMN', values: [...bpmnShapeKinds] },
];

export type ShapeChoice = { shape: DrawnShape; label: string; w: number; h: number };

const choice = (shape: DrawnShape, w: number, h: number, label = shapeOptions[shape]): ShapeChoice => ({ shape, label, w, h });
const bpmnSize = (shape: DrawnShape): [number, number] => shape === 'bpmn-task' || shape === 'bpmn-user-task' ? [160, 96] : [88, 88];

/** Formes du panneau de création, avec une taille de départ adaptée à chacune. */
export const shapeSections: { id: string; label: string; choices: ShapeChoice[] }[] = [
  { id: 'shapes', label: 'Formes', choices: [
    choice('ellipse', 128, 128, 'Cercle'), choice('rectangle', 128, 128, 'Carré'), choice('triangle', 136, 120), choice('diamond', 136, 136),
    choice('rounded-rectangle', 184, 104), choice('pentagon', 136, 130), choice('hexagon', 152, 128), choice('octagon', 128, 128),
    choice('star', 136, 132), choice('block-arrow', 160, 96), choice('chevron', 160, 96), choice('parallelogram', 176, 104),
    choice('cylinder', 120, 136), choice('cloud', 176, 120),
    choice('bubble-round-left', 168, 136), choice('bubble-round-right', 168, 136), choice('bubble-square-left', 184, 128),
    choice('bubble-square-right', 184, 128), choice('bubble-thought-left', 176, 144), choice('bubble-thought-right', 176, 144),
  ] },
  { id: 'flowchart', label: 'Organigramme', choices: [
    choice('rectangle', 184, 104, 'Processus'), choice('diamond', 160, 128, 'Décision'), choice('rounded-rectangle', 176, 72, 'Début ou fin'),
    choice('parallelogram', 184, 104, 'Entrée ou sortie'), choice('trapezoid', 176, 96, 'Opération manuelle'), choice('hexagon', 176, 104, 'Préparation'),
    choice('cylinder', 120, 136, 'Base de données'),
  ] },
  { id: 'bpmn', label: 'Processus BPMN', choices: bpmnShapeKinds.map(shape => choice(shape, ...bpmnSize(shape))) },
];

/** Sans les silhouettes, quand le serveur ne les annonce pas. */
export const offeredShapes = <Shape extends DrawnShape | { shape: DrawnShape }>(shapes: readonly Shape[], figures: boolean) =>
  figures ? shapes : shapes.filter(entry => !isFigure(typeof entry === 'string' ? entry : entry.shape));

export { isBpmnShape };
