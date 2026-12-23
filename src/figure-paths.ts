import type { Figure } from './model';

export type Vertex = readonly [x: number, y: number];
/** Trait dessiné à l’intérieur ou à côté du contour ; `closed` se remplit comme la forme. */
export type FigureDetail = { points: readonly Vertex[]; closed: boolean };
type Area = readonly [x: number, y: number, width: number, height: number];
export type FigureDrawing = {
  outline: readonly Vertex[];
  details?: readonly FigureDetail[];
  text: Area;
  /** Le contour se remplit sans se tracer : seuls les traits de `details` se voient. */
  bare?: true;
};

export const arc = (x: number, y: number, rx: number, ry: number, from: number, to: number, steps: number): Vertex[] =>
  Array.from({ length: steps + 1 }, (_, step) => {
    const angle = (from + (to - from) * step / steps) * Math.PI / 180;
    return [x + rx * Math.cos(angle), y + ry * Math.sin(angle)];
  });
export const mirrored = (points: readonly Vertex[]): Vertex[] => points.map(([x, y]) => [1 - x, y]);
const upright = (points: readonly Vertex[]): Vertex[] => points.map(([x, y]) => [y, x]);
const flipped = (points: readonly Vertex[]): Vertex[] => points.map(([x, y]) => [x, 1 - y]);
/** Bord ondulé, de `from` à `to`, autour de la hauteur `level`. */
const wave = (from: number, to: number, level: number, swell: number): Vertex[] =>
  Array.from({ length: 25 }, (_, step) => [from + (to - from) * step / 24, level + swell * Math.sin(2 * Math.PI * step / 24)]);
const line = (...points: Vertex[]): FigureDetail => ({ points, closed: false });

const box: readonly Vertex[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const circle = arc(0.5, 0.5, 0.5, 0.5, 0, 360, 48).slice(0, -1);
const arrowLeft: readonly Vertex[] = [[1, 0.28], [0.43, 0.28], [0.43, 0], [0, 0.5], [0.43, 1], [0.43, 0.72], [1, 0.72]];
const arrowBoth: readonly Vertex[] = [[0, 0.5], [0.28, 0], [0.28, 0.28], [0.72, 0.28], [0.72, 0], [1, 0.5], [0.72, 1], [0.72, 0.72], [0.28, 0.72], [0.28, 1]];
const bracket: readonly Vertex[] = [[0.1, 0], [0, 0], [0, 1], [0.1, 1]];
const halfBrace = [...arc(0.12, 0.1, 0.06, 0.1, 270, 180, 6), ...arc(0, 0.4, 0.06, 0.1, 0, 90, 6)];
const brace = [...halfBrace, ...flipped(halfBrace).reverse()];
const fold = [line([0.18, 0.22], [0.18, 0.78], [0.3, 0.78]), line([0.18, 0.78], [0.3, 1])];

type Added = Exclude<Figure, 'cylinder' | 'cloud' | `bubble-${string}`>;
/** Organigramme, flèches et bannières : dessins de Canevif, dans une boîte d’une unité de côté. */
export const addedFigures: Readonly<Record<Added, FigureDrawing>> = {
  terminator: { outline: [...arc(0.2, 0.5, 0.2, 0.5, 90, 270, 20), ...arc(0.8, 0.5, 0.2, 0.5, -90, 90, 20)], text: [0.1, 0.12, 0.8, 0.76] },
  document: { outline: [[1, 0], [0, 0], ...wave(0, 1, 0.9, 0.1)], text: [0.04, 0.04, 0.92, 0.76] },
  documents: { outline: [[1, 0], [0.14, 0], [0.14, 0.09], [0.07, 0.09], [0.07, 0.18], [0, 0.18], ...wave(0, 0.86, 0.91, 0.09), [0.86, 0.82], [0.93, 0.82], [0.93, 0.73], [1, 0.73]],
    details: [line([0.07, 0.18], [0.86, 0.18], [0.86, 0.82]), line([0.14, 0.09], [0.93, 0.09], [0.93, 0.73])], text: [0.03, 0.21, 0.8, 0.6] },
  'internal-storage': { outline: box, details: [line([0.12, 0], [0.12, 1]), line([0, 0.16], [1, 0.16])], text: [0.14, 0.18, 0.84, 0.8] },
  subprocess: { outline: box, details: [line([0.1, 0], [0.1, 1]), line([0.9, 0], [0.9, 1])], text: [0.12, 0.04, 0.76, 0.92] },
  'manual-operation': { outline: [[0, 0], [1, 0], [0.82, 1], [0.18, 1]], text: [0.2, 0.1, 0.6, 0.76] },
  'manual-input': { outline: [[0, 0.25], [1, 0], [1, 1], [0, 1]], text: [0.04, 0.26, 0.92, 0.7] },
  display: { outline: [[0, 0.5], [0.18, 0], ...arc(0.82, 0.5, 0.18, 0.5, -90, 90, 20), [0.18, 1]], text: [0.16, 0.1, 0.72, 0.8] },
  'off-page': { outline: [[0, 0], [1, 0], [1, 0.68], [0.5, 1], [0, 0.68]], text: [0.06, 0.05, 0.88, 0.68] },
  delay: { outline: [[0, 0], ...arc(0.6, 0.5, 0.4, 0.5, -90, 90, 24), [0, 1]], text: [0.05, 0.08, 0.8, 0.84] },
  or: { outline: circle, details: [line([0.5, 0], [0.5, 1]), line([0, 0.5], [1, 0.5])], text: [0.16, 0.16, 0.68, 0.68] },
  junction: { outline: circle, details: [line([0.1464, 0.1464], [0.8536, 0.8536]), line([0.8536, 0.1464], [0.1464, 0.8536])], text: [0.16, 0.16, 0.68, 0.68] },
  merge: { outline: [[0, 0], [1, 0], [0.5, 1]], text: [0.27, 0.06, 0.46, 0.46] },
  sort: { outline: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], details: [line([0, 0.5], [1, 0.5])], text: [0.2, 0.3, 0.6, 0.4] },
  collate: { outline: [[0, 0], [1, 0], [0.5, 0.5], [1, 1], [0, 1], [0.5, 0.5]], text: [0.27, 0.02, 0.46, 0.26] },
  'stored-data': { outline: [...arc(0.12, 0.5, 0.12, 0.5, 90, 270, 20), ...arc(1, 0.5, 0.12, 0.5, 270, 90, 20)], text: [0.08, 0.08, 0.78, 0.84] },
  'direct-data': { outline: [...arc(0.12, 0.5, 0.12, 0.5, 90, 270, 20), ...arc(0.88, 0.5, 0.12, 0.5, -90, 90, 20)],
    details: [{ points: arc(0.88, 0.5, 0.12, 0.5, 270, 90, 20), closed: false }], text: [0.06, 0.08, 0.68, 0.84] },
  brackets: { outline: box, details: [{ points: bracket, closed: false }, { points: mirrored(bracket), closed: false }], text: [0.08, 0.06, 0.84, 0.88], bare: true },
  braces: { outline: box, details: [{ points: brace, closed: false }, { points: mirrored(brace), closed: false }], text: [0.14, 0.06, 0.72, 0.88], bare: true },
  'arrow-left': { outline: arrowLeft, text: [0.45, 0.32, 0.48, 0.36] },
  'arrow-up': { outline: upright(arrowLeft), text: [0.3, 0.4, 0.4, 0.55] },
  'arrow-down': { outline: flipped(upright(arrowLeft)), text: [0.3, 0.05, 0.4, 0.55] },
  'arrow-both': { outline: arrowBoth, text: [0.16, 0.32, 0.68, 0.36] },
  'arrow-up-down': { outline: upright(arrowBoth), text: [0.3, 0.18, 0.4, 0.64] },
  'arrow-turn': { outline: [[0, 1], [0, 0.22], [0.6, 0.22], [0.6, 0], [1, 0.36], [0.6, 0.72], [0.6, 0.5], [0.28, 0.5], [0.28, 1]], text: [0.04, 0.24, 0.68, 0.24] },
  'arrow-return': { outline: [[0, 1], ...arc(0.39, 0.39, 0.39, 0.39, 180, 360, 20), [0.78, 0.58], [1, 0.58], [0.66, 1], [0.32, 0.58], [0.54, 0.58],
    ...arc(0.39, 0.39, 0.15, 0.15, 360, 180, 14), [0.24, 1]], text: [0.14, 0.04, 0.5, 0.2] },
  'arrow-tag': { outline: [[0, 0], [0.76, 0], [1, 0.5], [0.76, 1], [0, 1]], text: [0.05, 0.08, 0.74, 0.84] },
  ribbon: { outline: [[0.18, 0], [0.82, 0], [0.82, 0.22], [1, 0.22], [0.92, 0.61], [1, 1], [0.7, 1], [0.7, 0.78], [0.3, 0.78], [0.3, 1], [0, 1], [0.08, 0.61], [0, 0.22], [0.18, 0.22]],
    details: [...fold, ...fold.map(({ points }) => ({ points: mirrored(points), closed: false }))], text: [0.2, 0.06, 0.6, 0.66] },
  'banner-wave': { outline: [...wave(0, 1, 0.1, -0.1), ...wave(0, 1, 0.9, -0.1).reverse()], text: [0.05, 0.22, 0.9, 0.56] },
  'banner-notched': { outline: [[0, 0], [1, 0], [0.88, 0.5], [1, 1], [0, 1], [0.12, 0.5]], text: [0.15, 0.08, 0.7, 0.84] },
};
