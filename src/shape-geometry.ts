import { bpmnObjectGeometry, isBpmnShape } from './bpmn-shape.ts';
import { figureTextAreas, figureVertices, shownShape } from './figure-shapes.ts';
import type { BoardObject, Figure } from './model.ts';
import { plainCanvasLines } from './plain-text-lines.ts';

export type PolygonShapeKind = 'triangle' | 'diamond' | 'hexagon' | 'star'
  | 'parallelogram' | 'trapezoid' | 'pentagon' | 'chevron' | 'octagon' | 'block-arrow';

export type NormalizedPoint = readonly [x: number, y: number];
export type NormalizedLabelArea = readonly [x: number, y: number, width: number, height: number];

type RectangularShape = 'rectangle' | 'rounded-rectangle';
type PolygonVertices = readonly NormalizedPoint[];

export const shapeVertices: Readonly<Record<PolygonShapeKind | Figure, PolygonVertices>
  & Partial<Record<RectangularShape | 'ellipse', PolygonVertices>>> = {
  ...figureVertices,
  triangle: [[0.5, 0], [1, 1], [0, 1]],
  diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
  hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]],
  star: [[0.5, 0], [0.62, 0.34], [1, 0.38], [0.72, 0.62], [0.82, 1], [0.5, 0.79], [0.18, 1], [0.28, 0.62], [0, 0.38], [0.38, 0.34]],
  parallelogram: [[0.2, 0], [1, 0], [0.8, 1], [0, 1]],
  trapezoid: [[0.18, 0], [0.82, 0], [1, 1], [0, 1]],
  pentagon: [[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]],
  chevron: [[0, 0], [0.68, 0], [1, 0.5], [0.68, 1], [0, 1], [0.23, 0.5]],
  octagon: [[0.22, 0], [0.78, 0], [1, 0.22], [1, 0.78], [0.78, 1], [0.22, 1], [0, 0.78], [0, 0.22]],
  'block-arrow': [[0, 0.28], [0.57, 0.28], [0.57, 0], [1, 0.5], [0.57, 1], [0.57, 0.72], [0, 0.72]],
};

type LabelBox = { x: number; y: number; w: number; h: number };

// Base label areas in each shape's coordinate space, before renderer-specific text padding.
export const shapeTextAreas: Readonly<Record<PolygonShapeKind | Figure | 'ellipse', NormalizedLabelArea>
  & Partial<Record<RectangularShape, NormalizedLabelArea>>> = {
  ...figureTextAreas,
  ellipse: [0.16, 0.16, 0.68, 0.68],
  triangle: [0.29, 0.45, 0.42, 0.49],
  diamond: [0.2, 0.3, 0.6, 0.4],
  hexagon: [0.2, 0.12, 0.6, 0.76],
  star: [0.29, 0.34, 0.42, 0.33],
  parallelogram: [0.23, 0.16, 0.54, 0.68],
  trapezoid: [0.2, 0.16, 0.6, 0.68],
  pentagon: [0.22, 0.28, 0.56, 0.58],
  chevron: [0.26, 0.18, 0.39, 0.64],
  octagon: [0.17, 0.14, 0.66, 0.72],
  'block-arrow': [0.07, 0.32, 0.48, 0.36],
};

const bandInset = 2;
const outsideLabelLines = 6;
const labelLeading = 1.35;
/** Largeur estimée d’un caractère, en parts de la taille du texte : une capitale dépasse une minuscule ; flèches, tirets longs et points de suspension prennent un cadratin. */
const letterWidth = (letter: string) => /[\u2014\u2015\u2026\u2190-\u21ff\u2e80-\u{10ffff}]/u.test(letter) ? 1 : letter === letter.toLowerCase() ? 0.6 : 0.75;

/**
 * Libellé d’un événement ou d’une passerelle BPMN : il part sous le symbole et peut dépasser de son cadre,
 * sinon un symbole de 88 × 88 ne montrerait que son premier mot. Le symbole et ses liaisons ne bougent pas.
 */
function outsideLabelBox(object: BoardObject, band: LabelBox): LabelBox {
  const size = object.fontSize ?? 17;
  const w = Math.max(band.w, size * 9);
  const spare = w - band.w;
  const x = band.x - (object.textAlign === 'left' ? 0 : object.textAlign === 'right' ? spare : spare / 2);
  return { x, y: band.y, w, h: Math.max(band.h, size * labelLeading * outsideLabelLines + bandInset * 2) };
}

type Estimate = { text: string; width: number; height: number; size: number; count: number; widest: number };
/** L’estimation se redemande pour chaque symbole à chaque image, même hors de la vue. */
const estimates = new WeakMap<BoardObject, Estimate>();

/**
 * Place occupée par le libellé d’un symbole BPMN sous son cadre ; rien pour les autres objets.
 * Avec `measure`, le bloc de lignes tel que le tableau le peint. Sinon, une estimation qui le couvre, où un texte court
 * garde la bande du symbole : les côtés restent au fond du tableau.
 */
export function outsideLabelBounds(object: BoardObject, measure?: (value: string) => number): LabelBox | undefined {
  if (!object.text || !isBpmnShape(object.shape) || centersShapeLabel(object)) return undefined;
  const band = bpmnObjectGeometry(object)?.label;
  if (!band) return undefined;
  const box = outsideLabelBox(object, band);
  const size = object.fontSize ?? 17;
  const width = box.w - bandInset * 2;
  const height = box.h - bandInset * 2;
  const { text } = object;
  const known = measure ? undefined : estimates.get(object);
  let { count, widest } = known?.text === text && known.width === width && known.height === height && known.size === size ? known : { count: 0, widest: 0 };
  if (!count) {
    const widthOf = measure ?? (value => Array.from(value).reduce((total, letter) => total + letterWidth(letter), 0) * size);
    const lines = plainCanvasLines(text, { width, height }, size * labelLeading, widthOf);
    count = lines.length;
    widest = Math.min(width, Math.max(...lines.map(widthOf)));
    if (!measure) estimates.set(object, { text, width, height, size, count, widest });
  }
  const h = Math.min(box.h, count * size * labelLeading + bandInset * 2);
  if (!measure) return widest > band.w - bandInset * 2 ? { ...box, h } : { x: band.x, y: box.y, w: band.w, h };
  const spare = width - widest;
  return { x: box.x + bandInset + (object.textAlign === 'left' ? 0 : object.textAlign === 'right' ? spare : spare / 2), y: box.y, w: widest, h };
}

/** Cadre `frame` d’un objet, étendu au libellé qu’il peint au-dessous. */
export function withOutsideLabel(object: BoardObject, frame: LabelBox): LabelBox {
  const label = outsideLabelBounds(object);
  if (!label) return frame;
  const x = Math.min(frame.x, label.x);
  return { x, y: frame.y, w: Math.max(frame.x + frame.w, label.x + label.w) - x, h: Math.max(frame.y + frame.h, label.y + label.h) - frame.y };
}

/** Retrait du texte dans la surface rendue par `shapeLabelArea`. */
export function shapeLabelInset(area: ReturnType<typeof shapeLabelArea>, padding: number) {
  if (area.margined) return bandInset;
  return area.bounded ? Math.min(padding, area.box.w * 0.1, area.box.h * 0.1) : padding;
}

/** `margined` : la bande d’un symbole BPMN compte déjà ses marges, les ajouter deux fois masquerait une ligne. */
export function shapeLabelArea(object: BoardObject, bpmn?: LabelBox): { box: LabelBox; bounded: boolean; margined?: boolean } {
  if (bpmn) return { box: centersShapeLabel(object) ? bpmn : outsideLabelBox(object, bpmn), bounded: true, margined: true };
  const { x, y, w, h } = object;
  const shape = shownShape(object);
  const area = (object.type === 'rect' || object.type === 'ellipse') && shape && !isBpmnShape(shape)
    ? shapeTextAreas[shape] : undefined;
  const box = area ? { x: x + area[0] * w, y: y + area[1] * h, w: area[2] * w, h: area[3] * h } : { x, y, w, h };
  return { box, bounded: Boolean(area) };
}

/** Le libellé d’une forme se place à mi-hauteur ; un événement ou une passerelle BPMN garde le sien au-dessous. */
export function centersShapeLabel(object: Pick<BoardObject, 'type' | 'shape'>) {
  return (object.type === 'rect' || object.type === 'ellipse')
    && (!isBpmnShape(object.shape) || object.shape === 'bpmn-task' || object.shape === 'bpmn-user-task');
}
