import type { BoardObject } from './model';

export const spacingAxes = ['x', 'y'] as const;
export type SpacingAxis = (typeof spacingAxes)[number];
/** Une colonne (axe x) ou une rangée (axe y) de la sélection. */
export type SpacingBand = { start: number; end: number; objects: BoardObject[] };
export type SpacingGrid = Record<SpacingAxis, SpacingBand[]>;
type Box = { x: number; y: number; width: number; height: number };

/** L’écart avance de 24 en 24, le pas de la grille du tableau. À zéro, les objets se touchent sans se recouvrir. */
export const spacingStep = 24;
export const largestSpacing = 100 * spacingStep;

const sizes = { x: 'w', y: 'h' } as const;
const tolerance = 1;

function alignedBands(objects: readonly BoardObject[], axis: SpacingAxis): SpacingBand[] | undefined {
  const size = sizes[axis];
  const bands: SpacingBand[] = [];
  for (const object of [...objects].sort((first, second) => first[axis] - second[axis])) {
    const end = object[axis] + object[size];
    const band = bands.at(-1);
    if (band && object[axis] < band.end - tolerance) {
      band.objects.push(object);
      band.end = Math.max(band.end, end);
    } else bands.push({ start: object[axis], end, objects: [object] });
  }
  const aligned = ({ objects: members }: SpacingBand) => [0, 0.5, 1].some(ratio => {
    const marks = members.map(object => object[axis] + object[size] * ratio);
    return Math.max(...marks) - Math.min(...marks) <= tolerance;
  });
  return bands.every(aligned) ? bands : undefined;
}

/**
 * Colonnes et rangées d’une sélection, ou rien si elle ne forme pas une grille. Les objets d’une même colonne partagent leur bord
 * gauche, leur milieu ou leur bord droit ; de même pour une rangée. Une case peut rester vide, jamais en contenir deux, et chaque
 * objet tient aux autres par sa colonne ou sa rangée : deux notes en diagonale ne sont pas une grille.
 */
export function spacingGrid(objects: readonly BoardObject[]): SpacingGrid | undefined {
  if (objects.length < 2) return;
  const x = alignedBands(objects, 'x');
  const y = x && alignedBands(objects, 'y');
  if (!y) return;
  const column = bandOf(x);
  const row = bandOf(y);
  if (x.some(({ objects: members }) => new Set(members.map(({ id }) => row.get(id))).size < members.length)) return;
  const linked = new Set([x[0]]);
  for (const band of linked) for (const { id } of band.objects) linked.add(column.get(id)!).add(row.get(id)!);
  return linked.size === x.length + y.length ? { x, y } : undefined;
}

function bandOf(bands: readonly SpacingBand[]) {
  return new Map(bands.flatMap(band => band.objects.map(({ id }) => [id, band] as const)));
}

export function bandGap(bands: readonly SpacingBand[], index: number) {
  return Math.max(0, bands[index + 1].start - bands[index].end);
}

/** Position de chaque objet qui bouge : la première bande reste en place, toutes les suivantes prennent le même écart. */
export function spacedPositions(bands: readonly SpacingBand[], axis: SpacingAxis, gap: number): Map<string, number> {
  const positions = new Map<string, number>();
  let next = bands[0].start;
  for (const { start, end, objects } of bands) {
    if (Math.abs(next - start) > 1e-6) for (const object of objects) positions.set(object.id, object[axis] + next - start);
    next += end - start + gap;
  }
  return positions;
}

/** Écart voulu quand on tire de `distance` le trait de l’intervalle `index` : le trait reste sous le pointeur. */
export function draggedGap(bands: readonly SpacingBand[], index: number, distance: number) {
  const filled = bands.slice(0, index + 1).reduce((total, { start, end }) => total + end - start, 0);
  const line = (bands[index].end + bands[index + 1].start) / 2 + distance;
  return snappedGap((line - bands[0].start - filled) / (index + 0.5));
}

export function snappedGap(gap: number) {
  return Math.max(0, Math.min(largestSpacing, Math.round(gap / spacingStep) * spacingStep));
}

/** Écart suivant, au clavier : une valeur hors du pas rejoint d’abord le pas voisin. */
export function steppedGap(gap: number, steps: number) {
  const position = gap / spacingStep;
  return snappedGap(((steps > 0 ? Math.floor(position + 1e-6) : Math.ceil(position - 1e-6)) + steps) * spacingStep);
}

/** Intervalles d’un axe sur toute l’étendue de l’autre. Le trait se pose au milieu de chacun. */
export function spacingIntervals(grid: SpacingGrid, axis: SpacingAxis): Box[] {
  const bands = grid[axis];
  const across = grid[axis === 'x' ? 'y' : 'x'];
  const from = across[0].start;
  const length = Math.max(...across.map(band => band.end)) - from;
  return bands.slice(1).map((band, index) => {
    const start = bands[index].end;
    const width = Math.max(0, band.start - start);
    return axis === 'x' ? { x: start, y: from, width, height: length } : { x: from, y: start, width: length, height: width };
  });
}

/**
 * Trait le plus proche d’un point, à `reach` près, tous deux dans le repère du tableau. La prise n’entre jamais de plus d’un quart
 * dans les objets voisins : même au doigt, une petite note reste saisissable.
 */
export function spacingLineAt(grid: SpacingGrid, point: { x: number; y: number }, reach: number) {
  let found: { axis: SpacingAxis; index: number } | undefined;
  let closest = reach;
  for (const axis of spacingAxes) {
    const across = axis === 'x' ? 'y' : 'x';
    const smallest = Math.min(...grid[axis].map(({ start, end }) => end - start));
    spacingIntervals(grid, axis).forEach((box, index) => {
      const [width, length] = axis === 'x' ? [box.width, box.height] : [box.height, box.width];
      const distance = Math.abs(point[axis] - box[axis] - width / 2);
      if (point[across] < box[across] || point[across] > box[across] + length || distance > Math.min(closest, width / 2 + smallest / 4)
        || found && distance === closest) return;
      closest = distance;
      found = { axis, index };
    });
  }
  return found;
}
